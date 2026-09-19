require("dotenv").config();

const express = require("express");
const app = express();

app.set("trust proxy", 1);

const helmet = require("helmet");
const { MongoStore } = require("connect-mongo");
const mongoose = require("mongoose");
const path = require("path");
const methodOverride = require("method-override");
const bcrypt = require("bcrypt");
const crypto = require("crypto")
const User = require("./models/user.js");
const Complaint = require("./models/complaints.js");
const Room = require("./models/Room");
const Requirement = require("./models/Requirement.js");
const RequirementItem = require("./models/RequirementItem.js");
const session = require("express-session");
const rateLimit = require("express-rate-limit");
const cookieParser = require("cookie-parser");
const { doubleCsrf } = require("csrf-csrf");
const AppError = require("./utils/AppError");
const errorHandler = require("./middleware/errorHandler");

// =====================================================
// BREVO CONFIGURATION
// =====================================================
// =====================================================
// BREVO CONFIGURATION
// =====================================================

const { BrevoClient } = require("@getbrevo/brevo");

const brevoClient = new BrevoClient({
    apiKey: process.env.BREVO_API_KEY
});


// =====================================================
// SEND PASSWORD RESET CODE
// =====================================================

async function sendResetCode(email, resetCode) {

    await brevoClient.transactionalEmails.sendTransacEmail({

        sender: {
            name: process.env.BREVO_SENDER_NAME,
            email: process.env.BREVO_SENDER_EMAIL
        },

        to: [
            {
                email: email
            }
        ],

        subject: "Password Reset Verification Code",

        htmlContent: `
            <!DOCTYPE html>

            <html>

            <body style="
                font-family: Arial, sans-serif;
                background-color: #f5f5f5;
                padding: 30px;
            ">

                <div style="
                    max-width: 500px;
                    margin: auto;
                    background: white;
                    padding: 30px;
                    border-radius: 12px;
                ">

                    <h2>Password Reset</h2>

                    <p>
                        You requested to reset your StayFix password.
                    </p>

                    <p>
                        Your verification code is:
                    </p>

                    <div style="
                        font-size: 32px;
                        font-weight: bold;
                        letter-spacing: 8px;
                        text-align: center;
                        padding: 20px;
                        margin: 20px 0;
                        background-color: #f1f1f1;
                        border-radius: 8px;
                    ">
                        ${resetCode}
                    </div>

                    <p>
                        This code will expire in 10 minutes.
                    </p>

                    <p>
                        If you did not request a password reset,
                        you can safely ignore this email.
                    </p>

                </div>

            </body>

            </html>
        `
    });

}

app.use(
    helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                scriptSrc: [
    "'self'",
    "'unsafe-inline'",
    "https://cdn.jsdelivr.net"
],
                styleSrc: [
                    "'self'",
                    "https://cdn.jsdelivr.net",
                    "https://fonts.googleapis.com"
                ],
                fontSrc: [
    "'self'",
    "https://fonts.gstatic.com",
    "https://cdn.jsdelivr.net"
],
                imgSrc: [
                    "'self'",
                    "data:"
                ]
            }
        }
    })
);

app.set("views", path.join(__dirname, "views"));
app.set("view engine", "ejs");

app.use(express.static(path.join(__dirname, "public")));
app.use(express.urlencoded({ extended: true }));
app.use(methodOverride("_method"));

function getRoomCapacity(hostel, roomNumber) {
    if (hostel === "MVHR Hostel" && typeof roomNumber === "string" && roomNumber.endsWith("-A")) {
        return 1;
    }
    return 3;
}

function escapeRegex(string) {
    if (typeof string !== "string") return "";
    return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function initializeRooms() {

    const rooms = [];

    // MVHR Hostel
    // 9 floors × 16 rooms × 2 wings
    // Wing A: 1 student per room; Wing B: 3 students per room
    for (let floor = 1; floor <= 9; floor++) {

        for (let room = 1; room <= 16; room++) {

            const roomNumber =
                `${floor}${String(room).padStart(2, "0")}`;

            for (const section of ["A", "B"]) {

                rooms.push({
                    hostel: "MVHR Hostel",
                    roomNumber: `${roomNumber}-${section}`,
                    capacity: section === "A" ? 1 : 3
                });

            }
        }
    }


    // SRK Hostel
    // 3 floors × 16 rooms × 1 wing
    for (let floor = 1; floor <= 3; floor++) {

        for (let room = 1; room <= 16; room++) {

            const roomNumber =
                `${floor}${String(room).padStart(2, "0")}`;

            rooms.push({
                hostel: "SRK Hostel",
                roomNumber: roomNumber,
                capacity: 3
            });

        }
    }


    // Kalpana Chawla Hostel
    // 4 floors × 20 rooms × 2 wings
    for (let floor = 1; floor <= 4; floor++) {

        for (let room = 1; room <= 20; room++) {

            const roomNumber =
                `${floor}${String(room).padStart(2, "0")}`;

            for (const section of ["A", "B"]) {

                rooms.push({
                    hostel: "Kalpana Chawla Hostel",
                    roomNumber: `${roomNumber}-${section}`,
                    capacity: 3
                });

            }
        }
    }


    // Get current student count for each hostel + room
    // Existing students without a hostel are treated as MVHR Hostel.
    const studentCounts = await User.aggregate([

        {
            $match: {
                role: "student",
                roomNumber: {
                    $exists: true,
                    $ne: ""
                }
            }
        },

        {
            $group: {
                _id: {
                    hostel: {
                        $ifNull: ["$hostel", "MVHR Hostel"]
                    },
                    roomNumber: "$roomNumber"
                },

                count: {
                    $sum: 1
                }
            }
        }

    ]);


    const countMap = {};


    studentCounts.forEach(room => {

        const key =
            `${room._id.hostel}|${room._id.roomNumber}`;

        countMap[key] = room.count;

    });


    // Create missing rooms and update occupancy
    const operations = rooms.map(room => {

        const key =
            `${room.hostel}|${room.roomNumber}`;

        const capacity =
            room.capacity !== undefined
                ? room.capacity
                : getRoomCapacity(room.hostel, room.roomNumber);

        const occupied =
            Math.min(countMap[key] || 0, capacity);

        return {
            updateOne: {

                filter: {
                    hostel: room.hostel,
                    roomNumber: room.roomNumber
                },

                update: {

                    $setOnInsert: {
                        hostel: room.hostel,
                        roomNumber: room.roomNumber
                    },

                    $set: {
                        capacity: capacity,
                        occupied: occupied
                    }

                },

                upsert: true
            }
        };

    });


    await Room.bulkWrite(operations);


    console.log(
        `${rooms.length} room records initialized`
    );

}

const port = process.env.PORT || 3000;

async function startServer() {
    try {
        await mongoose.connect(process.env.MONGODB_URI, {
            serverSelectionTimeoutMS: 10000,
            connectTimeoutMS: 10000
        });

        console.log("connection successful");

        await initializeRooms();

        app.listen(port, () => {
            console.log(`Server is running on port ${port}`);
        });

    } catch (err) {
        console.error("Failed to start server:", err.message);
        process.exit(1);
    }
}

app.use(session({
    secret: process.env.SESSION_SECRET,

    store: MongoStore.create({
        mongoUrl: process.env.MONGODB_URI,
        collectionName: "sessions"
    }),

    resave: false,
    saveUninitialized: false,

    cookie: {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: 1000 * 60 * 60
    }
}));



app.use(cookieParser());
const {
    generateCsrfToken,
    doubleCsrfProtection,
    invalidCsrfTokenError
} = doubleCsrf({

    getSecret: () => process.env.SESSION_SECRET,

    getSessionIdentifier: (req) =>
        req.session?.user || req.session?.passwordResetUserId
            ? req.sessionID
            : "",

    cookieName: "csrf-token",

    getCsrfTokenFromRequest: (req) => req.body?._csrf,

    cookieOptions: {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/"
    }

});

app.use((req, res, next) => {
    if (req.method === "GET") {
        res.locals.csrfToken = generateCsrfToken(req, res);
    }
    next();
});

app.use(doubleCsrfProtection);

const {
    requireAuth,
    requireRole,
    isStudent,
    isFloorCoordinator,
    isHostelWarden,
    isChiefWarden,
    mustChangePassword
} = require("./middleware/auth");

function buildComplaintFilter(query, baseScope = {}) {
    const filter = { ...baseScope };
    let selectedType = "all";
    let selectedStatus = "all";
    let selectedHostel = "all";

    const validHostels = [
        "MVHR Hostel",
        "SRK Hostel",
        "Kalpana Chawla Hostel"
    ];

    if (query && typeof query.hostel === "string") {
        const rawHostel = query.hostel.trim();
        const matchedHostel = validHostels.find(
            h => h.toLowerCase() === rawHostel.toLowerCase()
        );
        if (matchedHostel) {
            selectedHostel = matchedHostel;
            if (!baseScope.hostel) {
                filter.hostel = matchedHostel;
            }
        } else if (rawHostel.toLowerCase() === "all" || rawHostel === "") {
            selectedHostel = "all";
        }
    }

    if (query && typeof query.type === "string") {
        const rawType = query.type.trim().toLowerCase();
        if (rawType === "room" || rawType === "floor") {
            selectedType = rawType;
            filter.complaintType = rawType;
        } else if (rawType === "all" || rawType === "") {
            selectedType = "all";
        }
    }

    if (query && typeof query.status === "string") {
        const rawStatus = query.status.trim();
        const validStatuses = ["Pending", "In Progress", "Resolved", "Rejected"];
        const matchedStatus = validStatuses.find(
            s => s.toLowerCase() === rawStatus.toLowerCase()
        );
        if (matchedStatus) {
            selectedStatus = matchedStatus;
            filter.status = matchedStatus;
        } else if (rawStatus.toLowerCase() === "all" || rawStatus === "") {
            selectedStatus = "all";
        }
    }

    return { filter, selectedType, selectedStatus, selectedHostel };
}

app.get("/", (req, res) => {
    res.render("home");
});
app.get("/login", (req, res, next) => {
    try {
        const csrfToken = generateCsrfToken(req, res);
        const sessionExpired =
            req.query.expired !== undefined ||
            req.query.sessionExpired !== undefined;

        res.render("login", {
            csrfToken: csrfToken,
            error: null,
            email: "",
            sessionExpired: sessionExpired
        });

    } catch (err) {
        return next(err);
    }
});

app.get("/register", (req, res, next) => {
    try {
        res.render("register");
    } catch (err) {
        return next(err);
    }
});

const registerLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: "Too many registration attempts from this IP. Please try again later."
});

app.post("/register", registerLimiter, async (req, res, next) => {

    try {

        if (!req.body || typeof req.body !== "object") {
            return res.status(400).send("Invalid registration request");
        }

        const {
            name,
            studentId,
            email,
            hostel,
            roomNumber,
            username,
            password
        } = req.body;

        if (
            typeof name !== "string" ||
            typeof studentId !== "string" ||
            typeof email !== "string" ||
            typeof hostel !== "string" ||
            typeof roomNumber !== "string" ||
            typeof username !== "string" ||
            typeof password !== "string"
        ) {
            return res.status(400).send("Invalid input: all registration fields must be strings");
        }


        const validHostels = [
            "MVHR Hostel",
            "SRK Hostel",
            "Kalpana Chawla Hostel"
        ];


        if (!validHostels.includes(hostel)) {

            return res.status(400).send(
                "Invalid hostel"
            );

        }


        let validRoom = false;


        if (hostel === "MVHR Hostel") {

            validRoom =
                /^[1-9](0[1-9]|1[0-6])-[AB]$/.test(
                    roomNumber
                );

        }


        else if (hostel === "SRK Hostel") {

            validRoom =
                /^[1-3](0[1-9]|1[0-6])$/.test(
                    roomNumber
                );

        }


        else if (hostel === "Kalpana Chawla Hostel") {

            validRoom =
                /^[1-4](0[1-9]|1[0-9]|20)-[AB]$/.test(
                    roomNumber
                );

        }


        if (!validRoom) {

            return res.status(400).send(
                "Invalid room number"
            );

        }


        if (!password || password.length < 8) {

            return res.status(400).send(
                "Password must be at least 8 characters"
            );

        }


        const existingUsername = await User.findOne({
            username: username
        });


        if (existingUsername) {

            return res.send(
                "Username already exists"
            );

        }


        const existingEmail = await User.findOne({
            email: email
        });


        if (existingEmail) {

            return res.send(
                "Email already exists"
            );

        }


        const existingStudentId = await User.findOne({
            studentId: studentId
        });


        if (existingStudentId) {

            return res.send(
                "Student ID already exists"
            );

        }


        const hashedPassword =
            await bcrypt.hash(password, 10);


        const maxCapacity = getRoomCapacity(hostel, roomNumber);

        const currentStudentCount = await User.countDocuments({
            hostel: hostel,
            roomNumber: roomNumber,
            role: "student"
        });

        if (currentStudentCount >= maxCapacity) {

            return res.send(
                "This room is already full or does not exist"
            );

        }

        const room = await Room.findOneAndUpdate(

            {
                hostel: hostel,

                roomNumber: roomNumber,

                occupied: {
                    $lt: maxCapacity
                }
            },

            {
                $inc: {
                    occupied: 1
                }
            },

            {
                new: true
            }

        );


        if (!room) {

            return res.send(
                "This room is already full or does not exist"
            );

        }


        try {

            const newUser = new User({

                name: name,

                studentId: studentId,

                email: email,

                hostel: hostel,

                roomNumber: roomNumber,

                username: username,

                password: hashedPassword,

                role: "student",

                mustChangePassword: false

            });


            await newUser.save();


            console.log(
                "Student registered:",
                username,
                hostel,
                roomNumber
            );


            res.redirect("/login");


        } catch (err) {


            await Room.findOneAndUpdate(

                {
                    hostel: hostel,

                    roomNumber: roomNumber,

                    occupied: {
                        $gt: 0
                    }
                },

                {
                    $inc: {
                        occupied: -1
                    }
                }

            );


            if (err.code === 11000) {

                return res.status(400).send(
                    "Username, email, or student ID already exists"
                );

            }


            throw err;

        }


    } catch (err) {
        return next(err);
    }

});

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: "Too many login attempts. Please try again later."
});

app.post("/login", loginLimiter, (req, res, next) => {

    let {
        email,
        password
    } = req.body;

    if (
        typeof email !== "string" ||
        typeof password !== "string" ||
        !email.trim() ||
        !password
    ) {
        const csrfToken = generateCsrfToken(req, res);
        return res.status(400).render("login", {
            csrfToken: csrfToken,
            error: "Email/username and password are required",
            email: typeof email === "string" ? email : ""
        });
    }

    email = email.trim();

    User.findOne({
        $or: [
            {
                email: email
            },
            {
                studentId: email
            },
            {
                username: email
            }
        ]
    })

    .then((user) => {

        if (!user) {
            const csrfToken = generateCsrfToken(req, res);
            return res.status(401).render("login", {
                csrfToken: csrfToken,
                error: "Invalid username/email/student ID or password",
                email: email || ""
            });
        }

        bcrypt.compare(password, user.password)

        .then((result) => {

            if (result) {

                req.session.regenerate((err) => {

                    if (err) {
                        console.log(err);
                        const csrfToken = generateCsrfToken(req, res);
                        return res.status(500).render("login", {
                            csrfToken: csrfToken,
                            error: "Something went wrong",
                            email: email || ""
                        });
                    }

                    req.session.user = {
                        id: user._id,
                        name: user.name,
                        username: user.username,
                        role: user.role,
                        studentId: user.studentId,
                        hostel:user.hostel,
                        roomNumber: user.roomNumber,
                        assignedFloor: user.assignedFloor,
                        mustChangePassword: user.mustChangePassword
                    };

                    generateCsrfToken(req, res, {
                        overwrite: true
                    });

                    console.log("login successful");

                    if (
                        user.mustChangePassword === true &&
                        user.role !== "student"
                    ) {
                        return res.redirect("/change-password");
                    }

                    if (user.role === "student") {
                        return res.redirect("/student/dashboard");

                    } else if (user.role === "floor_coordinator") {
                        return res.redirect(
                            "/floor-coordinator/dashboard"
                        );

                    } else if (user.role === "hostel_warden") {
                        return res.redirect(
                            "/hostel-warden/dashboard"
                        );

                    } else if (user.role === "chief_warden") {
                        return res.redirect(
                            "/chief-warden/dashboard"
                        );

                    } else {
                        const csrfToken = generateCsrfToken(req, res);
                        return res.status(400).render("login", {
                            csrfToken: csrfToken,
                            error: "Invalid user role",
                            email: email || ""
                        });
                    }

                });

            } else {

                const csrfToken = generateCsrfToken(req, res);
                return res.status(401).render("login", {
                    csrfToken: csrfToken,
                    error: "Invalid username/email/student ID or password",
                    email: email || ""
                });

            }

        })

        .catch((err) => {
            return next(err);
        });

    })

    .catch((err) => {
        return next(err);
    });

});

app.get("/forgot-password", (req, res) => {

    res.render("forgot-password", {
        csrfToken: res.locals.csrfToken
    });

});

const forgotPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: "Too many password reset attempts. Please try again later."
});

app.post("/forgot-password", forgotPasswordLimiter, async (req, res, next) => {

    try {

        const {
            email
        } = req.body;


        // Check email
        if (typeof email !== "string" || !email.trim()) {

            return res.status(400).send(
                "A valid email address is required"
            );

        }


        // Find user
        const user = await User.findOne({
            email: email.trim().toLowerCase()
        });


        if (!user) {

            return res.send(
                "No account found with that email"
            );

        }


        // Generate secure 6-digit verification code
        const resetCode = crypto
            .randomInt(100000, 1000000)
            .toString();


        // Hash the code before storing it
        const resetCodeHash =
            await bcrypt.hash(
                resetCode,
                12
            );


        // Save reset code
        user.resetCodeHash = resetCodeHash;

        user.resetCodeExpires =
            new Date(
                Date.now() + 10 * 60 * 1000
            );

        user.resetCodeAttempts = 0;

        await user.save();


        // Save user ID in session
        req.session.passwordResetUserId =
            user._id.toString();


        // Make sure verification is not already active
        req.session.passwordResetVerified =
            false;


        // Send the code using Brevo
        await sendResetCode(
            user.email,
            resetCode
        );


        console.log(
            "Password reset code sent to:",
            user.email
        );


        // Go to verification page
        res.redirect(
            "/verify-reset-code"
        );


    } catch (err) {

        console.error(
            "Forgot password / Brevo error:",
            err
        );

        return next(err);

    }

});


app.get("/verify-reset-code", (req, res) => {

    if (!req.session.passwordResetUserId) {
        return res.redirect("/forgot-password");
    }

    res.render("verify-reset-code", {
        csrfToken: res.locals.csrfToken
    });

});


const verifyResetCodeLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: "Too many verification attempts. Please try again later."
});

app.post("/verify-reset-code", verifyResetCodeLimiter, async (req, res, next) => {

    try {

        if (!req.session.passwordResetUserId) {
            return res.redirect("/forgot-password");
        }

        const {
            code
        } = req.body;

        if (typeof code !== "string" || !code.trim()) {
            return res.status(400).send(
                "Verification code is required"
            );
        }

        const user = await User.findById(
            req.session.passwordResetUserId
        );

        if (!user) {
            return res.redirect("/forgot-password");
        }

        if (
            !user.resetCodeHash ||
            !user.resetCodeExpires
        ) {
            return res.send(
                "No active verification code"
            );
        }

        if (
            user.resetCodeExpires.getTime() <
            Date.now()
        ) {

            user.resetCodeHash = undefined;
            user.resetCodeExpires = undefined;
            user.resetCodeAttempts = 0;

            await user.save();

            return res.send(
                "Verification code has expired"
            );
        }

        if (user.resetCodeAttempts >= 5) {
            return res.send(
                "Too many incorrect attempts. Please request a new code."
            );
        }

        const codeMatches = await bcrypt.compare(
            code.trim(),
            user.resetCodeHash
        );

        if (!codeMatches) {

            user.resetCodeAttempts += 1;

            await user.save();

            return res.send(
                "Incorrect verification code"
            );
        }

        user.resetCodeHash = undefined;
        user.resetCodeExpires = undefined;
        user.resetCodeAttempts = 0;

        await user.save();

        req.session.passwordResetVerified = true;

        res.redirect("/reset-password");

    } catch (err) {

        return next(err);

    }

});

app.get("/reset-password", (req, res) => {

    if (
        !req.session.passwordResetUserId ||
        !req.session.passwordResetVerified
    ) {
        return res.redirect("/forgot-password");
    }

    res.render("change-password", {
        resetMode: true,
        csrfToken: res.locals.csrfToken
    });

});

app.post("/reset-password", async (req, res, next) => {

    try {

        if (
            !req.session.passwordResetUserId ||
            !req.session.passwordResetVerified
        ) {
            return res.redirect("/forgot-password");
        }

        const {
            newPassword,
            confirmPassword
        } = req.body;

        if (
            typeof newPassword !== "string" ||
            typeof confirmPassword !== "string" ||
            !newPassword ||
            !confirmPassword
        ) {
            return res.status(400).send(
                "All password fields are required"
            );
        }

        if (newPassword !== confirmPassword) {
            return res.status(400).send(
                "New passwords do not match"
            );
        }

        if (newPassword.length < 8) {
            return res.status(400).send(
                "New password must be at least 8 characters"
            );
        }

        const user = await User.findById(
            req.session.passwordResetUserId
        );

        if (!user) {
            return res.redirect("/forgot-password");
        }

        const hashedPassword = await bcrypt.hash(
            newPassword,
            12
        );

        user.password = hashedPassword;
        user.mustChangePassword = false;

        await user.save();

        req.session.destroy((err) => {

            if (err) {
                console.log(err);
            }

            res.redirect("/login");

        });

    } catch (err) {

        return next(err);

    }

});

app.get("/change-password", requireAuth, (req, res) => {

    const successMessage = req.query.success ? "Password changed successfully." : null;

    res.render("change-password", {
        resetMode: false,
        csrfToken: res.locals.csrfToken,
        error: null,
        success: successMessage,
        user: req.session.user
    });

});

app.post("/change-password", requireAuth, async (req, res, next) => {

    try {

        const currentPassword = typeof req.body.currentPassword === "string" ? req.body.currentPassword : "";
        const newPassword = typeof req.body.newPassword === "string" ? req.body.newPassword : "";
        const confirmPassword = typeof req.body.confirmPassword === "string" ? req.body.confirmPassword : "";

        if (
            !currentPassword ||
            !newPassword ||
            !confirmPassword
        ) {
            const csrfToken = generateCsrfToken(req, res);
            return res.status(400).render("change-password", {
                resetMode: false,
                csrfToken: csrfToken,
                error: "All password fields are required",
                success: null,
                user: req.session.user
            });
        }

        if (newPassword !== confirmPassword) {
            const csrfToken = generateCsrfToken(req, res);
            return res.status(400).render("change-password", {
                resetMode: false,
                csrfToken: csrfToken,
                error: "New passwords do not match",
                success: null,
                user: req.session.user
            });
        }

        if (newPassword.length < 8) {
            const csrfToken = generateCsrfToken(req, res);
            return res.status(400).render("change-password", {
                resetMode: false,
                csrfToken: csrfToken,
                error: "New password must be at least 8 characters",
                success: null,
                user: req.session.user
            });
        }

        if (currentPassword === newPassword) {
            const csrfToken = generateCsrfToken(req, res);
            return res.status(400).render("change-password", {
                resetMode: false,
                csrfToken: csrfToken,
                error: "New password cannot be the same as your current password",
                success: null,
                user: req.session.user
            });
        }

        const user = await User.findById(
            req.session.user.id
        );

        if (!user) {
            return res.redirect("/login");
        }

        const passwordMatches = await bcrypt.compare(
            currentPassword,
            user.password
        );

        if (!passwordMatches) {
            const csrfToken = generateCsrfToken(req, res);
            return res.status(400).render("change-password", {
                resetMode: false,
                csrfToken: csrfToken,
                error: "Current password is incorrect",
                success: null,
                user: req.session.user
            });
        }

        const isSameAsCurrent = await bcrypt.compare(
            newPassword,
            user.password
        );

        if (isSameAsCurrent) {
            const csrfToken = generateCsrfToken(req, res);
            return res.status(400).render("change-password", {
                resetMode: false,
                csrfToken: csrfToken,
                error: "New password cannot be the same as your current password",
                success: null,
                user: req.session.user
            });
        }

        const hashedPassword = await bcrypt.hash(
            newPassword,
            12
        );

        user.password = hashedPassword;
        user.mustChangePassword = false;

        await user.save();

        req.session.user.mustChangePassword = false;

        req.session.save((err) => {
            if (err) {
                return next(err);
            }
            return res.redirect("/change-password?success=1");
        });

    } catch (err) {
        return next(err);
    }

});

app.get("/logout", requireAuth, (req, res, next) => {

    req.session.destroy((err) => {

        if (err) {
            console.log(err);
            return next(err);
        }

        res.redirect("/login");

    });

});

app.get(
    "/student/dashboard",
    isStudent,
    async (req, res, next) => {

        try {

            const [complaints, requirementCount] = await Promise.all([
                Complaint.find({
                    student: req.session.user.id
                }).sort({
                    createdAt: -1
                }).lean(),
                Requirement.countDocuments({
                    student: req.session.user.id
                })
            ]);

            const complaintCount = complaints.length;

            res.render("student-dashboard.ejs", {
                user: req.session.user,
                complaints: complaints,
                complaintCount: complaintCount,
                requirementCount: requirementCount
            });

        } catch (err) {

            return next(err);

        }

    }
);

app.get(
    "/complaints",
    isStudent,
    async (req, res, next) => {

        try {

            const baseScope = {
                student: req.session.user.id
            };

            const { filter, selectedType, selectedStatus } = buildComplaintFilter(req.query, baseScope);

            const complaints = await Complaint.find(filter)
                .sort({
                    createdAt: -1
                })
                .lean();

            res.render("student-complaints.ejs", {
                user: req.session.user,
                complaints: complaints,
                selectedType: selectedType,
                selectedStatus: selectedStatus
            });

        } catch (err) {

            return next(err);

        }

    }
);

app.get("/complaints/new", isStudent, (req, res) => {

    res.render("new-complaint.ejs", {
        user: req.session.user
    });

});
app.post(
    "/complaints",
    isStudent,
    async (req, res, next) => {

        try {

            const {
                complaintType,
                category,
                title,
                description
            } = req.body;

            if (
                typeof complaintType !== "string" ||
                typeof category !== "string" ||
                typeof title !== "string" ||
                typeof description !== "string"
            ) {
                return res.status(400).send(
                    "Invalid complaint input data"
                );
            }

            const allowedTypes = ["room", "floor"];
            if (!complaintType || !allowedTypes.includes(complaintType)) {
                return res.status(400).send(
                    "Invalid complaint type"
                );
            }

            const allowedCategories = [
                "Electrical",
                "Plumbing",
                "Cleaning",
                "Food",
                "Internet",
                "Furniture",
                "Other"
            ];

            if (!allowedCategories.includes(category)) {
                return res.status(400).send(
                    "Invalid complaint category"
                );
            }

            if (
                !title ||
                title.trim().length < 3 ||
                title.trim().length > 100
            ) {
                return res.status(400).send(
                    "Title must be between 3 and 100 characters"
                );
            }

            if (
                !description ||
                description.trim().length < 10 ||
                description.trim().length > 1000
            ) {
                return res.status(400).send(
                    "Description must be between 10 and 1000 characters"
                );
            }

            // Server-side duplicate prevention: check if identical pending complaint already exists in database
            const existingPendingComplaint = await Complaint.findOne({
                student: req.session.user.id,
                complaintType: complaintType,
                category: category,
                title: title.trim(),
                description: description.trim(),
                status: "Pending"
            });

            if (existingPendingComplaint) {
                console.log("Duplicate complaint submission safely ignored");
                return res.redirect("/student/dashboard");
            }

            const newComplaint = new Complaint({
                student: req.session.user.id,
                studentName: req.session.user.name,
                hostel: req.session.user.hostel,
                roomNumber: req.session.user.roomNumber,
                complaintType: complaintType,
                category: category,
                title: title.trim(),
                description: description.trim()
            });

            await newComplaint.save();

            console.log("complaint was saved");

            res.redirect("/student/dashboard");

        } catch (err) {

            return next(err);

        }

    }
);

app.get(
    "/floor-coordinator/dashboard",
    isFloorCoordinator,
    async (req, res, next) => {

        try {

            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;

            const baseScope = {
                hostel: hostel,
                roomNumber: {
                    $regex: "^" + escapeRegex(floor)
                }
            };

            const { filter, selectedType, selectedStatus } = buildComplaintFilter(req.query, baseScope);

            const [complaints, complaintCount, pendingCount, requirementCount, catalogueCount] = await Promise.all([
                Complaint.find(filter).sort({
                    createdAt: -1
                }).lean(),
                Complaint.countDocuments(baseScope),
                Complaint.countDocuments({
                    ...baseScope,
                    status: "Pending"
                }),
                Requirement.countDocuments({
                    hostel: hostel,
                    floor: floor
                }),
                RequirementItem.countDocuments({
                    hostel: hostel,
                    floor: floor
                })
            ]);

            res.render(
                "floor-coordinator-dashboard.ejs",
                {
                    user: req.session.user,
                    complaints: complaints,
                    complaintCount: complaintCount,
                    pendingCount: pendingCount,
                    requirementCount: requirementCount,
                    catalogueCount: catalogueCount,
                    selectedType: selectedType,
                    selectedStatus: selectedStatus
                }
            );

        } catch (err) {

            return next(err);

        }

    }
);
app.get(
    "/floor-coordinator/complaints/:id",
    isFloorCoordinator,
    async (req, res, next) => {

        try {

            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;

            const complaint = await Complaint.findOne({
                _id: req.params.id,
                hostel: hostel,
                roomNumber: {
                    $regex: "^" + escapeRegex(floor)
                }
            }).lean();

            if (!complaint) {
                return res.status(404).send(
                    "Complaint not found"
                );
            }

            res.render(
                "floor-coordinator-complaint.ejs",
                {
                    user: req.session.user,
                    complaint: complaint
                }
            );

        } catch (err) {

            return next(err);

        }

    }
);

app.post(
    "/floor-coordinator/complaints/:id/status",
    isFloorCoordinator,
    async (req, res, next) => {

        try {

            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;

            const {
                status
            } = req.body;

            const allowedStatuses = [
                "Pending",
                "In Progress",
                "Resolved",
                "Rejected"
            ];

            if (typeof status !== "string" || !allowedStatuses.includes(status)) {
                return res.status(400).send(
                    "Invalid status"
                );
            }

            // Atomic conditional update ensuring duplicate requests cannot perform redundant mutations
            const updateResult = await Complaint.updateOne(
                {
                    _id: req.params.id,
                    hostel: hostel,
                    roomNumber: {
                        $regex: "^" + escapeRegex(floor)
                    },
                    status: { $ne: status }
                },
                {
                    $set: { status: status }
                }
            );

            if (updateResult.modifiedCount === 0) {
                const existing = await Complaint.findOne({
                    _id: req.params.id,
                    hostel: hostel,
                    roomNumber: {
                        $regex: "^" + escapeRegex(floor)
                    }
                });

                if (!existing) {
                    return res.status(404).send("Complaint not found");
                }
                // Record exists and is already in the requested status (duplicate request) -> redirect safely
                return res.redirect("/floor-coordinator/complaints/" + req.params.id);
            }

            res.redirect(
                "/floor-coordinator/complaints/" +
                req.params.id
            );

        } catch (err) {

            return next(err);

        }

    }
);

app.get(
    "/hostel-warden/dashboard",
    mustChangePassword,
    async (req, res, next) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "hostel_warden") {
            return res.redirect("/login");
        }

        try {

            const hostel = req.session.user.hostel;
            const validHostels = [
                "MVHR Hostel",
                "SRK Hostel",
                "Kalpana Chawla Hostel"
            ];

            if (!hostel || !validHostels.includes(hostel)) {
                return res.status(403).send(
                    "Access denied: No valid hostel assigned to this warden account"
                );
            }

            const baseScope = {
                hostel: hostel
            };

            const { filter, selectedType, selectedStatus } = buildComplaintFilter(req.query, baseScope);

            let page = parseInt(req.query.page, 10);
            if (isNaN(page) || page < 1) {
                page = 1;
            }
            const limit = 30;
            const skip = (page - 1) * limit;

            const [complaints, totalComplaints, complaintCount, pendingCount, inProgressCount, resolvedCount] = await Promise.all([
                Complaint.find(filter)
                    .sort({
                        createdAt: -1
                    })
                    .skip(skip)
                    .limit(limit)
                    .lean(),
                Complaint.countDocuments(filter),
                Complaint.countDocuments(baseScope),
                Complaint.countDocuments({
                    ...baseScope,
                    status: "Pending"
                }),
                Complaint.countDocuments({
                    ...baseScope,
                    status: "In Progress"
                }),
                Complaint.countDocuments({
                    ...baseScope,
                    status: "Resolved"
                })
            ]);

            const totalPages = Math.max(1, Math.ceil(totalComplaints / limit));

            res.render(
                "hostel-warden-dashboard.ejs",
                {
                    user: req.session.user,
                    complaints: complaints,
                    currentPage: page,
                    totalPages: totalPages,
                    totalComplaints: totalComplaints,
                    complaintCount: complaintCount,
                    pendingCount: pendingCount,
                    inProgressCount: inProgressCount,
                    resolvedCount: resolvedCount,
                    selectedType: selectedType,
                    selectedStatus: selectedStatus
                }
            );

        } catch (err) {

            return next(err);

        }

    }
);

app.get(
    "/hostel-warden/complaints/:id",
    mustChangePassword,
    async (req, res, next) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "hostel_warden") {
            return res.redirect("/login");
        }

        try {

            const hostel = req.session.user.hostel;
            const validHostels = [
                "MVHR Hostel",
                "SRK Hostel",
                "Kalpana Chawla Hostel"
            ];

            if (!hostel || !validHostels.includes(hostel)) {
                return res.status(403).send(
                    "Access denied: No valid hostel assigned to this warden account"
                );
            }

            const complaint = await Complaint.findOne({
                _id: req.params.id,
                hostel: hostel
            }).lean();

            if (!complaint) {
                return res.status(404).send(
                    "Complaint not found"
                );
            }

            res.render(
                "hostel-warden-complaint.ejs",
                {
                    user: req.session.user,
                    complaint: complaint
                }
            );

        } catch (err) {

            return next(err);

        }

    }
);

app.post(
    "/hostel-warden/complaints/:id/status",
    mustChangePassword,
    async (req, res, next) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "hostel_warden") {
            return res.redirect("/login");
        }

        try {

            const {
                status
            } = req.body;

            const allowedStatuses = [
                "Pending",
                "In Progress",
                "Resolved",
                "Rejected"
            ];

            if (typeof status !== "string" || !allowedStatuses.includes(status)) {
                return res.status(400).send(
                    "Invalid status"
                );
            }

            const hostel = req.session.user.hostel;
            const validHostels = [
                "MVHR Hostel",
                "SRK Hostel",
                "Kalpana Chawla Hostel"
            ];

            if (!hostel || !validHostels.includes(hostel)) {
                return res.status(403).send(
                    "Access denied: No valid hostel assigned to this warden account"
                );
            }

            // Atomic conditional update ensuring duplicate requests cannot perform redundant mutations
            const updateResult = await Complaint.updateOne(
                {
                    _id: req.params.id,
                    hostel: hostel,
                    status: { $ne: status }
                },
                {
                    $set: { status: status }
                }
            );

            if (updateResult.modifiedCount === 0) {
                const existing = await Complaint.findOne({
                    _id: req.params.id,
                    hostel: hostel
                });

                if (!existing) {
                    return res.status(404).send("Complaint not found");
                }
                // Record exists and is already in the requested status (duplicate request) -> redirect safely
                return res.redirect("/hostel-warden/complaints/" + req.params.id);
            }

            res.redirect(
                "/hostel-warden/complaints/" +
                req.params.id
            );

        } catch (err) {

            return next(err);

        }

    }
);

app.get(
    "/chief-warden/dashboard",
    mustChangePassword,
    async (req, res, next) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "chief_warden") {
            return res.redirect("/login");
        }

        try {

            const baseScope = {};

            const { filter, selectedType, selectedStatus, selectedHostel } = buildComplaintFilter(req.query, baseScope);

            let page = parseInt(req.query.page, 10);
            if (isNaN(page) || page < 1) {
                page = 1;
            }
            const limit = 30;
            const skip = (page - 1) * limit;

            const [complaints, totalComplaints, complaintCount, pendingCount, inProgressCount, resolvedCount] = await Promise.all([
                Complaint.find(filter)
                    .sort({
                        createdAt: -1
                    })
                    .skip(skip)
                    .limit(limit)
                    .lean(),
                Complaint.countDocuments(filter),
                Complaint.countDocuments(baseScope),
                Complaint.countDocuments({
                    status: "Pending"
                }),
                Complaint.countDocuments({
                    status: "In Progress"
                }),
                Complaint.countDocuments({
                    status: "Resolved"
                })
            ]);

            const totalPages = Math.max(1, Math.ceil(totalComplaints / limit));

            res.render(
                "chief-warden-dashboard.ejs",
                {
                    user: req.session.user,
                    complaints: complaints,
                    currentPage: page,
                    totalPages: totalPages,
                    totalComplaints: totalComplaints,
                    complaintCount: complaintCount,
                    pendingCount: pendingCount,
                    inProgressCount: inProgressCount,
                    resolvedCount: resolvedCount,
                    selectedType: selectedType,
                    selectedStatus: selectedStatus,
                    selectedHostel: selectedHostel
                }
            );

        } catch (err) {

            return next(err);

        }

    }
);

app.get(
    "/chief-warden/complaints/:id",
    mustChangePassword,
    async (req, res, next) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "chief_warden") {
            return res.redirect("/login");
        }

        try {

            const complaint = await Complaint.findById(
                req.params.id
            ).lean();

            if (!complaint) {
                return res.status(404).send(
                    "Complaint not found"
                );
            }

            res.render(
                "chief-warden-complaint.ejs",
                {
                    user: req.session.user,
                    complaint: complaint
                }
            );

        } catch (err) {

            return next(err);

        }

    }
);

app.post(
    "/chief-warden/complaints/:id/status",
    mustChangePassword,
    async (req, res, next) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "chief_warden") {
            return res.redirect("/login");
        }

        try {

            const {
                status
            } = req.body;

            const allowedStatuses = [
                "Pending",
                "In Progress",
                "Resolved",
                "Rejected"
            ];

            if (typeof status !== "string" || !allowedStatuses.includes(status)) {
                return res.status(400).send(
                    "Invalid status"
                );
            }

            // Atomic conditional update ensuring duplicate requests cannot perform redundant mutations
            const updateResult = await Complaint.updateOne(
                {
                    _id: req.params.id,
                    status: { $ne: status }
                },
                {
                    $set: { status: status }
                }
            );

            if (updateResult.modifiedCount === 0) {
                const existing = await Complaint.findById(req.params.id);
                if (!existing) {
                    return res.status(404).send("Complaint not found");
                }
                // Record exists and is already in the requested status (duplicate request) -> redirect safely
                return res.redirect("/chief-warden/complaints/" + req.params.id);
            }

            res.redirect(
                "/chief-warden/complaints/" +
                req.params.id
            );

        } catch (err) {

            return next(err);

        }

    }
);

// =====================================================
// ROOM REQUIREMENTS & CATALOGUE HELPERS
// =====================================================

function getStudentFloor(roomNumber) {
    if (!roomNumber) return "1";
    return roomNumber.charAt(0);
}

async function getRequirementAggregations(matchFilter) {
    return await Requirement.aggregate([
        { $match: matchFilter },
        {
            $group: {
                _id: {
                    itemName: "$itemName",
                    itemCategory: "$itemCategory"
                },
                totalQuantity: { $sum: "$quantity" },
                requestCount: { $sum: 1 },
                pendingQuantity: {
                    $sum: {
                        $cond: [{ $eq: ["$currentStage", "completed"] }, 0, "$quantity"]
                    }
                },
                approvedQuantity: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "Approved"] }, "$quantity", 0]
                    }
                },
                rooms: { $addToSet: "$roomNumber" }
            }
        },
        {
            $project: {
                _id: 0,
                itemName: "$_id.itemName",
                itemCategory: "$_id.itemCategory",
                totalQuantity: 1,
                requestCount: 1,
                pendingQuantity: 1,
                approvedQuantity: 1,
                roomCount: { $size: "$rooms" },
                rooms: 1
            }
        },
        { $sort: { totalQuantity: -1, itemName: 1 } }
    ]);
}

async function getHostelApprovedAssetAggregations(hostel) {
    return await Requirement.aggregate([
        {
            $match: {
                hostel: hostel,
                status: { $in: ["Pending Chief Warden", "Approved"] },
                history: {
                    $elemMatch: {
                        stage: "hostel_warden",
                        action: "Approved"
                    }
                }
            }
        },
        {
            $group: {
                _id: {
                    itemName: "$itemName",
                    itemCategory: "$itemCategory"
                },
                itemName: { $first: "$itemName" },
                itemCategory: { $first: "$itemCategory" },
                catalogueItem: { $first: "$catalogueItem" },
                totalQuantity: { $sum: "$quantity" },
                requestCount: { $sum: 1 },
                pendingChiefWardenQuantity: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "Pending Chief Warden"] }, "$quantity", 0]
                    }
                },
                approvedQuantity: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "Approved"] }, "$quantity", 0]
                    }
                },
                rooms: { $addToSet: "$roomNumber" }
            }
        },
        {
            $project: {
                _id: 0,
                itemName: 1,
                itemCategory: 1,
                catalogueItem: 1,
                totalQuantity: 1,
                requestCount: 1,
                pendingChiefWardenQuantity: 1,
                approvedQuantity: 1,
                roomCount: { $size: "$rooms" },
                rooms: 1
            }
        },
        { $sort: { totalQuantity: -1, itemName: 1 } }
    ]);
}

async function getCampusApprovedAssetAggregations() {
    return await Requirement.aggregate([
        {
            $match: {
                status: { $in: ["Pending Chief Warden", "Approved"] },
                history: {
                    $elemMatch: {
                        stage: "hostel_warden",
                        action: "Approved"
                    }
                }
            }
        },
        {
            $group: {
                _id: {
                    itemName: "$itemName",
                    itemCategory: "$itemCategory"
                },
                itemName: { $first: "$itemName" },
                itemCategory: { $first: "$itemCategory" },
                catalogueItem: { $first: "$catalogueItem" },
                mvhrQuantity: {
                    $sum: {
                        $cond: [{ $eq: ["$hostel", "MVHR Hostel"] }, "$quantity", 0]
                    }
                },
                srkQuantity: {
                    $sum: {
                        $cond: [{ $eq: ["$hostel", "SRK Hostel"] }, "$quantity", 0]
                    }
                },
                kalpanaQuantity: {
                    $sum: {
                        $cond: [{ $eq: ["$hostel", "Kalpana Chawla Hostel"] }, "$quantity", 0]
                    }
                },
                totalQuantity: { $sum: "$quantity" },
                requestCount: { $sum: 1 },
                pendingChiefWardenQuantity: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "Pending Chief Warden"] }, "$quantity", 0]
                    }
                },
                approvedQuantity: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "Approved"] }, "$quantity", 0]
                    }
                },
                hostels: { $addToSet: "$hostel" },
                rooms: { $addToSet: "$roomNumber" }
            }
        },
        {
            $project: {
                _id: 0,
                itemName: 1,
                itemCategory: 1,
                catalogueItem: 1,
                mvhrQuantity: 1,
                srkQuantity: 1,
                kalpanaQuantity: 1,
                totalQuantity: 1,
                requestCount: 1,
                pendingChiefWardenQuantity: 1,
                approvedQuantity: 1,
                hostels: 1,
                hostelCount: { $size: "$hostels" },
                roomCount: { $size: "$rooms" },
                rooms: 1
            }
        },
        { $sort: { totalQuantity: -1, itemName: 1 } }
    ]);
}

async function getChiefWardenHostelSummary() {
    const rawResults = await Requirement.aggregate([
        {
            $match: {
                status: { $in: ["Pending Chief Warden", "Approved"] },
                history: {
                    $elemMatch: {
                        stage: "hostel_warden",
                        action: "Approved"
                    }
                }
            }
        },
        {
            $group: {
                _id: "$hostel",
                requirementCount: { $sum: 1 },
                totalUnits: { $sum: "$quantity" },
                pendingChiefWardenUnits: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "Pending Chief Warden"] }, "$quantity", 0]
                    }
                },
                approvedUnits: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "Approved"] }, "$quantity", 0]
                    }
                }
            }
        },
        {
            $project: {
                _id: 0,
                hostel: "$_id",
                requirementCount: 1,
                totalUnits: 1,
                pendingChiefWardenUnits: 1,
                approvedUnits: 1
            }
        }
    ]);

    const hostelOrder = await getDynamicHostelList();
    const hostelMap = {};
    rawResults.forEach(item => {
        if (item.hostel) {
            hostelMap[item.hostel] = item;
        }
    });

    const hostels = hostelOrder.map(hostelName => {
        return hostelMap[hostelName] || {
            hostel: hostelName,
            requirementCount: 0,
            totalUnits: 0,
            pendingChiefWardenUnits: 0,
            approvedUnits: 0
        };
    });

    const total = hostels.reduce((acc, curr) => ({
        requirementCount: acc.requirementCount + curr.requirementCount,
        totalUnits: acc.totalUnits + curr.totalUnits,
        pendingChiefWardenUnits: acc.pendingChiefWardenUnits + curr.pendingChiefWardenUnits,
        approvedUnits: acc.approvedUnits + curr.approvedUnits
    }), {
        requirementCount: 0,
        totalUnits: 0,
        pendingChiefWardenUnits: 0,
        approvedUnits: 0
    });

    return {
        hostels,
        total
    };
}

const STANDARD_HOSTELS = [
    "MVHR Hostel",
    "SRK Hostel",
    "Kalpana Chawla Hostel"
];

async function getDynamicHostelList() {
    const distinctHostels = await Requirement.distinct("hostel");
    const ordered = [...STANDARD_HOSTELS];
    distinctHostels.forEach(h => {
        if (h && !ordered.includes(h)) {
            ordered.push(h);
        }
    });
    return ordered;
}

async function getHostelWardenRequirementAggregations(hostel) {
    return await Requirement.aggregate([
        {
            $match: {
                hostel: hostel,
                currentStage: "hostel_warden",
                status: "Pending Hostel Warden"
            }
        },
        {
            $group: {
                _id: {
                    itemName: "$itemName",
                    itemCategory: "$itemCategory"
                },
                totalQuantity: { $sum: "$quantity" },
                requestCount: { $sum: 1 }
            }
        },
        {
            $project: {
                _id: 0,
                itemName: "$_id.itemName",
                itemCategory: "$_id.itemCategory",
                totalQuantity: 1,
                requestCount: 1
            }
        },
        { $sort: { totalQuantity: -1, itemName: 1 } }
    ]);
}

async function getChiefWardenAssetMatrix() {
    const matchFilter = {
        status: { $in: ["Pending Chief Warden", "Approved"] },
        history: {
            $elemMatch: {
                stage: "hostel_warden",
                action: "Approved"
            }
        }
    };

    const rawMatrix = await Requirement.aggregate([
        { $match: matchFilter },
        {
            $group: {
                _id: {
                    itemName: "$itemName",
                    itemCategory: "$itemCategory",
                    hostel: "$hostel"
                },
                quantity: { $sum: "$quantity" },
                requestCount: { $sum: 1 },
                pendingChiefWardenQuantity: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "Pending Chief Warden"] }, "$quantity", 0]
                    }
                },
                approvedQuantity: {
                    $sum: {
                        $cond: [{ $eq: ["$status", "Approved"] }, "$quantity", 0]
                    }
                }
            }
        },
        {
            $group: {
                _id: {
                    itemName: "$_id.itemName",
                    itemCategory: "$_id.itemCategory"
                },
                hostelData: {
                    $push: {
                        hostel: "$_id.hostel",
                        quantity: "$quantity",
                        requestCount: "$requestCount",
                        pendingChiefWardenQuantity: "$pendingChiefWardenQuantity",
                        approvedQuantity: "$approvedQuantity"
                    }
                },
                totalQuantity: { $sum: "$quantity" },
                totalRequests: { $sum: "$requestCount" },
                pendingChiefWardenQuantity: { $sum: "$pendingChiefWardenQuantity" },
                approvedQuantity: { $sum: "$approvedQuantity" }
            }
        },
        {
            $project: {
                _id: 0,
                itemName: "$_id.itemName",
                itemCategory: "$_id.itemCategory",
                hostelData: 1,
                totalQuantity: 1,
                totalRequests: 1,
                pendingChiefWardenQuantity: 1,
                approvedQuantity: 1
            }
        },
        {
            $sort: { totalQuantity: -1, itemName: 1 }
        }
    ]);

    const hostelList = await getDynamicHostelList();

    const matrix = rawMatrix.map(row => {
        const hostelQuantities = {};
        hostelList.forEach(h => {
            hostelQuantities[h] = 0;
        });

        row.hostelData.forEach(item => {
            if (item.hostel) {
                hostelQuantities[item.hostel] = item.quantity;
            }
        });

        return {
            itemName: row.itemName,
            itemCategory: row.itemCategory,
            hostelQuantities: hostelQuantities,
            totalQuantity: row.totalQuantity,
            totalRequests: row.totalRequests,
            pendingChiefWardenQuantity: row.pendingChiefWardenQuantity,
            approvedQuantity: row.approvedQuantity
        };
    });

    const hostelColumnTotals = {};
    hostelList.forEach(h => {
        hostelColumnTotals[h] = 0;
    });

    let grandTotal = 0;
    let grandPendingUnits = 0;
    let grandApprovedUnits = 0;

    matrix.forEach(row => {
        hostelList.forEach(h => {
            hostelColumnTotals[h] += (row.hostelQuantities[h] || 0);
        });
        grandTotal += row.totalQuantity;
        grandPendingUnits += row.pendingChiefWardenQuantity;
        grandApprovedUnits += row.approvedQuantity;
    });

    return {
        hostelList,
        matrix,
        hostelColumnTotals,
        grandTotal,
        grandPendingUnits,
        grandApprovedUnits
    };
}

// =====================================================
// FLOOR COORDINATOR: CATALOGUE ROUTES
// =====================================================

app.get(
    "/floor-coordinator/catalogue",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "floor_coordinator") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;

            const items = await RequirementItem.find({
                hostel: hostel,
                floor: floor
            }).sort({ category: 1, name: 1 }).lean();

            res.render("floor-coordinator-catalogue.ejs", {
                user: req.session.user,
                items: items,
                csrfToken: res.locals.csrfToken
            });
        } catch (err) {
            return next(err);
        }
    }
);

app.post(
    "/floor-coordinator/catalogue",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "floor_coordinator") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;
            const { name, category, description, maxQuantityPerRequest } = req.body;

            if (
                typeof name !== "string" ||
                typeof category !== "string" ||
                (description !== undefined && typeof description !== "string")
            ) {
                return res.status(400).send("Invalid input format: name and category must be strings");
            }

            const allowedCategories = [
                "Furniture",
                "Electrical",
                "Bedding & Mattress",
                "Fixtures & Fittings",
                "Study Supplies",
                "Other"
            ];

            if (!name || name.trim().length < 2 || name.trim().length > 100) {
                return res.status(400).send("Item name must be between 2 and 100 characters");
            }

            if (!allowedCategories.includes(category)) {
                return res.status(400).send("Invalid item category");
            }

            const parsedMax = parseInt(maxQuantityPerRequest, 10);
            if (isNaN(parsedMax) || parsedMax < 1 || parsedMax > 20) {
                return res.status(400).send("Max quantity per request must be between 1 and 20");
            }

            const existingItem = await RequirementItem.findOne({
                hostel: hostel,
                floor: floor,
                name: { $regex: new RegExp(`^${escapeRegex(name.trim())}$`, "i") }
            });

            if (existingItem) {
                return res.status(400).send("A catalogue item with this name already exists for your floor");
            }

            const newItem = new RequirementItem({
                name: name.trim(),
                category: category,
                description: description ? description.trim() : "",
                hostel: hostel,
                floor: floor,
                isActive: true,
                maxQuantityPerRequest: parsedMax,
                createdBy: req.session.user.id
            });

            await newItem.save();
            res.redirect("/floor-coordinator/catalogue");
        } catch (err) {
            if (err.code === 11000) {
                // If a duplicate request arrived and the item was already created, redirect safely to catalogue
                return res.redirect("/floor-coordinator/catalogue");
            }
            return next(err);
        }
    }
);

app.post(
    "/floor-coordinator/catalogue/:id/edit",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "floor_coordinator") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;
            const { name, category, description, maxQuantityPerRequest } = req.body;

            if (
                typeof name !== "string" ||
                typeof category !== "string" ||
                (description !== undefined && typeof description !== "string")
            ) {
                return res.status(400).send("Invalid input format: name and category must be strings");
            }

            const allowedCategories = [
                "Furniture",
                "Electrical",
                "Bedding & Mattress",
                "Fixtures & Fittings",
                "Study Supplies",
                "Other"
            ];

            if (!name || name.trim().length < 2 || name.trim().length > 100) {
                return res.status(400).send("Item name must be between 2 and 100 characters");
            }

            if (!allowedCategories.includes(category)) {
                return res.status(400).send("Invalid item category");
            }

            const parsedMax = parseInt(maxQuantityPerRequest, 10);
            if (isNaN(parsedMax) || parsedMax < 1 || parsedMax > 20) {
                return res.status(400).send("Max quantity per request must be between 1 and 20");
            }

            const existingDuplicate = await RequirementItem.findOne({
                _id: { $ne: req.params.id },
                hostel: hostel,
                floor: floor,
                name: { $regex: new RegExp(`^${escapeRegex(name.trim())}$`, "i") }
            });

            if (existingDuplicate) {
                return res.status(400).send("A catalogue item with this name already exists for your floor");
            }

            const item = await RequirementItem.findOne({
                _id: req.params.id,
                hostel: hostel,
                floor: floor
            });

            if (!item) {
                return res.status(404).send("Catalogue item not found or unauthorized");
            }

            item.name = name.trim();
            item.category = category;
            item.description = description ? description.trim() : "";
            item.maxQuantityPerRequest = parsedMax;

            await item.save();
            res.redirect("/floor-coordinator/catalogue");
        } catch (err) {
            if (err.code === 11000) {
                return res.status(400).send("A catalogue item with this name already exists for your floor");
            }
            return next(err);
        }
    }
);

app.post(
    "/floor-coordinator/catalogue/:id/toggle",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "floor_coordinator") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;
            const { action } = req.body;

            if (typeof action !== "string") {
                return res.status(400).send("Invalid action format");
            }

            const targetActive = action === "enable" ? true : (action === "disable" ? false : null);

            if (targetActive !== null) {
                // Atomic conditional update ensuring duplicate requests do not toggle back and forth
                const updateResult = await RequirementItem.updateOne(
                    {
                        _id: req.params.id,
                        hostel: hostel,
                        floor: floor,
                        isActive: !targetActive
                    },
                    {
                        $set: { isActive: targetActive }
                    }
                );

                if (updateResult.modifiedCount === 0) {
                    const existing = await RequirementItem.findOne({
                        _id: req.params.id,
                        hostel: hostel,
                        floor: floor
                    });

                    if (!existing) {
                        return res.status(404).send("Catalogue item not found or unauthorized");
                    }

                    // Already in requested state (duplicate request) -> redirect safely
                    return res.redirect("/floor-coordinator/catalogue");
                }
            } else {
                const item = await RequirementItem.findOne({
                    _id: req.params.id,
                    hostel: hostel,
                    floor: floor
                });

                if (!item) {
                    return res.status(404).send("Catalogue item not found or unauthorized");
                }

                item.isActive = !item.isActive;
                await item.save();
            }

            res.redirect("/floor-coordinator/catalogue");
        } catch (err) {
            return next(err);
        }
    }
);

// =====================================================
// STUDENT: REQUIREMENTS ROUTES
// =====================================================

app.get(
    "/requirements",
    isStudent,
    async (req, res, next) => {
        try {
            const requirements = await Requirement.find({
                student: req.session.user.id
            }).sort({
                createdAt: -1
            }).lean();

            res.render("student-requirements.ejs", {
                user: req.session.user,
                requirements: requirements
            });
        } catch (err) {
            return next(err);
        }
    }
);

app.get(
    "/requirements/new",
    isStudent,
    async (req, res, next) => {
        try {
            const hostel = req.session.user.hostel;
            const floor = getStudentFloor(req.session.user.roomNumber);

            const catalogueItems = await RequirementItem.find({
                hostel: hostel,
                floor: floor,
                isActive: true
            }).sort({
                category: 1,
                name: 1
            }).lean();

            res.render("new-requirement.ejs", {
                user: req.session.user,
                floor: floor,
                catalogueItems: catalogueItems,
                csrfToken: res.locals.csrfToken
            });
        } catch (err) {
            return next(err);
        }
    }
);

app.post(
    "/requirements",
    isStudent,
    async (req, res, next) => {
        try {
            const { catalogueItemId, quantity, reason } = req.body;
            const hostel = req.session.user.hostel;
            const floor = getStudentFloor(req.session.user.roomNumber);

            if (
                typeof catalogueItemId !== "string" ||
                typeof reason !== "string"
            ) {
                return res.status(400).send("Invalid requirement input format");
            }

            if (!catalogueItemId) {
                return res.status(400).send("Please select a catalogue item");
            }

            const catalogueItem = await RequirementItem.findOne({
                _id: catalogueItemId,
                hostel: hostel,
                floor: floor,
                isActive: true
            });

            if (!catalogueItem) {
                return res.status(400).send("Selected catalogue item is invalid, inactive, or not available for your floor");
            }

            const maxAllowed = catalogueItem.maxQuantityPerRequest || 5;
            const parsedQuantity = parseInt(quantity, 10);

            if (isNaN(parsedQuantity) || parsedQuantity < 1 || parsedQuantity > maxAllowed) {
                return res.status(400).send(`Quantity must be between 1 and ${maxAllowed}`);
            }

            if (!reason || reason.trim().length < 5 || reason.trim().length > 1000) {
                return res.status(400).send("Reason must be between 5 and 1000 characters");
            }

            // Server-side duplicate prevention: check if identical pending requirement already exists in current stage
            const existingPendingRequirement = await Requirement.findOne({
                student: req.session.user.id,
                catalogueItem: catalogueItem._id,
                quantity: parsedQuantity,
                reason: reason.trim(),
                currentStage: "floor_coordinator",
                status: "Pending Floor Coordinator"
            });

            if (existingPendingRequirement) {
                console.log("Duplicate requirement submission safely ignored");
                return res.redirect("/requirements");
            }

            const newRequirement = new Requirement({
                student: req.session.user.id,
                studentName: req.session.user.name,
                studentId: req.session.user.studentId,
                hostel: hostel,
                roomNumber: req.session.user.roomNumber,
                floor: floor,
                catalogueItem: catalogueItem._id,
                itemName: catalogueItem.name,
                itemCategory: catalogueItem.category,
                quantity: parsedQuantity,
                reason: reason.trim(),
                currentStage: "floor_coordinator",
                status: "Pending Floor Coordinator",
                history: []
            });

            await newRequirement.save();
            res.redirect("/requirements");
        } catch (err) {
            return next(err);
        }
    }
);

// =====================================================
// FLOOR COORDINATOR: REQUIREMENTS ROUTES
// =====================================================

app.get(
    "/floor-coordinator/requirements",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "floor_coordinator") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;

            const [requirements, aggregations] = await Promise.all([
                Requirement.find({
                    hostel: hostel,
                    floor: floor
                }).sort({
                    createdAt: -1
                }).lean(),
                getRequirementAggregations({
                    hostel: hostel,
                    floor: floor
                })
            ]);

            res.render("floor-coordinator-requirements.ejs", {
                user: req.session.user,
                requirements: requirements,
                aggregations: aggregations
            });
        } catch (err) {
            return next(err);
        }
    }
);

app.get(
    "/floor-coordinator/requirements/:id",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "floor_coordinator") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;

            const requirement = await Requirement.findOne({
                _id: req.params.id,
                hostel: hostel,
                floor: floor
            }).lean();

            if (!requirement) {
                return res.status(404).send("Requirement not found or access denied");
            }

            res.render("floor-coordinator-requirement-detail.ejs", {
                user: req.session.user,
                requirement: requirement,
                csrfToken: res.locals.csrfToken
            });
        } catch (err) {
            return next(err);
        }
    }
);

app.post(
    "/floor-coordinator/requirements/:id/review",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "floor_coordinator") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;
            const { action, remarks } = req.body;

            if (
                typeof action !== "string" ||
                (remarks !== undefined && typeof remarks !== "string")
            ) {
                return res.status(400).send("Invalid review input format");
            }

            const allowedActions = ["Approved", "Rejected"];
            if (!allowedActions.includes(action)) {
                return res.status(400).send("Invalid review action");
            }

            const nextStage = action === "Approved" ? "hostel_warden" : "completed";
            const nextStatus = action === "Approved" ? "Pending Hostel Warden" : "Rejected by Floor Coordinator";

            const historyEntry = {
                stage: "floor_coordinator",
                action: action,
                reviewedBy: req.session.user.id,
                reviewerName: req.session.user.name,
                reviewerRole: req.session.user.role,
                remarks: remarks ? remarks.trim() : "",
                reviewedAt: new Date()
            };

            // Atomic conditional update ensuring the requirement can only advance once from floor_coordinator stage
            const updateResult = await Requirement.updateOne(
                {
                    _id: req.params.id,
                    hostel: hostel,
                    floor: floor,
                    currentStage: "floor_coordinator",
                    status: "Pending Floor Coordinator"
                },
                {
                    $set: {
                        currentStage: nextStage,
                        status: nextStatus
                    },
                    $push: {
                        history: historyEntry
                    }
                }
            );

            if (updateResult.modifiedCount === 0) {
                const existing = await Requirement.findOne({
                    _id: req.params.id,
                    hostel: hostel,
                    floor: floor
                });

                if (!existing) {
                    return res.status(404).send("Requirement not found or access denied");
                }

                // If already reviewed or advanced past floor_coordinator stage (duplicate request), redirect safely
                return res.redirect("/floor-coordinator/requirements/" + req.params.id);
            }

            res.redirect("/floor-coordinator/requirements/" + req.params.id);
        } catch (err) {
            return next(err);
        }
    }
);

// =====================================================
// HOSTEL WARDEN: REQUIREMENTS ROUTES
// =====================================================

app.get(
    "/hostel-warden/requirements",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "hostel_warden") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const validHostels = [
                "MVHR Hostel",
                "SRK Hostel",
                "Kalpana Chawla Hostel"
            ];

            if (!hostel || !validHostels.includes(hostel)) {
                return res.status(403).send("Access denied: No valid hostel assigned to this warden account");
            }

            const [aggregations, forwardedStats] = await Promise.all([
                getHostelWardenRequirementAggregations(hostel),
                Requirement.aggregate([
                    {
                        $match: {
                            hostel: hostel,
                            status: { $in: ["Pending Chief Warden", "Approved"] },
                            history: {
                                $elemMatch: {
                                    stage: "hostel_warden",
                                    action: "Approved"
                                }
                            }
                        }
                    },
                    {
                        $group: {
                            _id: null,
                            totalUnits: { $sum: "$quantity" },
                            count: { $sum: 1 }
                        }
                    }
                ])
            ]);

            const totalPendingUnits = aggregations.reduce((acc, curr) => acc + curr.totalQuantity, 0);
            const totalPendingRequests = aggregations.reduce((acc, curr) => acc + curr.requestCount, 0);
            const distinctItemCount = aggregations.length;
            const forwardedUnits = forwardedStats.length > 0 ? forwardedStats[0].totalUnits : 0;
            const forwardedCount = forwardedStats.length > 0 ? forwardedStats[0].count : 0;

            res.render("hostel-warden-requirements.ejs", {
                user: req.session.user,
                aggregations: aggregations,
                totalPendingUnits: totalPendingUnits,
                totalPendingRequests: totalPendingRequests,
                distinctItemCount: distinctItemCount,
                forwardedUnits: forwardedUnits,
                forwardedCount: forwardedCount,
                csrfToken: res.locals.csrfToken
            });
        } catch (err) {
            return next(err);
        }
    }
);

app.post(
    "/hostel-warden/requirements/approve-all",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "hostel_warden") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const validHostels = [
                "MVHR Hostel",
                "SRK Hostel",
                "Kalpana Chawla Hostel"
            ];

            if (!hostel || !validHostels.includes(hostel)) {
                return res.status(403).send("Access denied: No valid hostel assigned to this warden account");
            }

            const now = new Date();
            const historyEntry = {
                stage: "hostel_warden",
                action: "Approved",
                reviewedBy: req.session.user.id,
                reviewerName: req.session.user.name,
                reviewerRole: req.session.user.role,
                remarks: "Bulk approved by Hostel Warden",
                reviewedAt: now
            };

            // Atomic conditional bulk update on matching requirements in hostel_warden stage only.
            // If duplicate requests arrive, only the first request matches pending records;
            // subsequent requests match 0 records and do not duplicate history entries.
            await Requirement.updateMany(
                {
                    hostel: hostel,
                    currentStage: "hostel_warden",
                    status: "Pending Hostel Warden"
                },
                {
                    $set: {
                        currentStage: "chief_warden",
                        status: "Pending Chief Warden"
                    },
                    $push: {
                        history: historyEntry
                    }
                }
            );

            res.redirect("/hostel-warden/requirements");
        } catch (err) {
            return next(err);
        }
    }
);

app.get(
    "/hostel-warden/approved-assets",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "hostel_warden") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const validHostels = [
                "MVHR Hostel",
                "SRK Hostel",
                "Kalpana Chawla Hostel"
            ];

            if (!hostel || !validHostels.includes(hostel)) {
                return res.status(403).send("Access denied: No valid hostel assigned to this warden account");
            }

            const selectedItem =
                typeof req.query.item === "string" && req.query.item.trim()
                    ? req.query.item.trim()
                    : null;

            const approvedMatchFilter = {
                hostel: hostel,
                status: { $in: ["Pending Chief Warden", "Approved"] },
                history: {
                    $elemMatch: {
                        stage: "hostel_warden",
                        action: "Approved"
                    }
                }
            };

            const [approvedAggregations, approvedRequirements] = await Promise.all([
                getHostelApprovedAssetAggregations(hostel),
                Requirement.find(
                    selectedItem
                        ? { ...approvedMatchFilter, itemName: selectedItem }
                        : approvedMatchFilter
                ).sort({ createdAt: -1 }).lean()
            ]);

            res.render("hostel-warden-approved-assets.ejs", {
                user: req.session.user,
                aggregations: approvedAggregations,
                requirements: approvedRequirements,
                selectedItem: selectedItem,
                csrfToken: res.locals.csrfToken
            });
        } catch (err) {
            return next(err);
        }
    }
);

app.get(
    "/hostel-warden/requirements/:id",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "hostel_warden") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const requirement = await Requirement.findOne({
                _id: req.params.id,
                hostel: hostel
            }).lean();

            if (!requirement) {
                return res.status(404).send("Requirement not found or access denied");
            }

            res.render("hostel-warden-requirement-detail.ejs", {
                user: req.session.user,
                requirement: requirement,
                csrfToken: res.locals.csrfToken
            });
        } catch (err) {
            return next(err);
        }
    }
);

app.post(
    "/hostel-warden/requirements/:id/review",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "hostel_warden") {
            return res.redirect("/login");
        }

        try {
            const hostel = req.session.user.hostel;
            const { action, remarks } = req.body;

            if (
                typeof action !== "string" ||
                (remarks !== undefined && typeof remarks !== "string")
            ) {
                return res.status(400).send("Invalid review input format");
            }

            const allowedActions = ["Approved", "Rejected"];
            if (!allowedActions.includes(action)) {
                return res.status(400).send("Invalid review action");
            }

            const nextStage = action === "Approved" ? "chief_warden" : "completed";
            const nextStatus = action === "Approved" ? "Pending Chief Warden" : "Rejected by Hostel Warden";

            const historyEntry = {
                stage: "hostel_warden",
                action: action,
                reviewedBy: req.session.user.id,
                reviewerName: req.session.user.name,
                reviewerRole: req.session.user.role,
                remarks: remarks ? remarks.trim() : "",
                reviewedAt: new Date()
            };

            // Atomic conditional update ensuring the requirement can only advance once from hostel_warden stage
            const updateResult = await Requirement.updateOne(
                {
                    _id: req.params.id,
                    hostel: hostel,
                    currentStage: "hostel_warden",
                    status: "Pending Hostel Warden"
                },
                {
                    $set: {
                        currentStage: nextStage,
                        status: nextStatus
                    },
                    $push: {
                        history: historyEntry
                    }
                }
            );

            if (updateResult.modifiedCount === 0) {
                const existing = await Requirement.findOne({
                    _id: req.params.id,
                    hostel: hostel
                });

                if (!existing) {
                    return res.status(404).send("Requirement not found or access denied");
                }

                // If already reviewed or advanced past hostel_warden stage (duplicate request), redirect safely
                return res.redirect("/hostel-warden/requirements/" + req.params.id);
            }

            res.redirect("/hostel-warden/requirements/" + req.params.id);
        } catch (err) {
            return next(err);
        }
    }
);

// =====================================================
// CHIEF WARDEN: REQUIREMENTS ROUTES
// =====================================================

app.get(
    "/chief-warden/requirements",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "chief_warden") {
            return res.redirect("/login");
        }

        try {
            const [assetMatrix, hostelSummary] = await Promise.all([
                getChiefWardenAssetMatrix(),
                getChiefWardenHostelSummary()
            ]);

            res.render("chief-warden-requirements.ejs", {
                user: req.session.user,
                hostelList: assetMatrix.hostelList,
                matrix: assetMatrix.matrix,
                hostelColumnTotals: assetMatrix.hostelColumnTotals,
                grandTotal: assetMatrix.grandTotal,
                grandPendingUnits: assetMatrix.grandPendingUnits,
                grandApprovedUnits: assetMatrix.grandApprovedUnits,
                hostelSummary: hostelSummary
            });
        } catch (err) {
            return next(err);
        }
    }
);

app.get(
    "/chief-warden/approved-assets",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "chief_warden") {
            return res.redirect("/login");
        }

        try {
            const selectedItem =
                typeof req.query.item === "string" && req.query.item.trim()
                    ? req.query.item.trim()
                    : null;
            const selectedCategory =
                typeof req.query.category === "string" && req.query.category.trim()
                    ? req.query.category.trim()
                    : null;

            const approvedMatchFilter = {
                status: { $in: ["Pending Chief Warden", "Approved"] },
                history: {
                    $elemMatch: {
                        stage: "hostel_warden",
                        action: "Approved"
                    }
                }
            };

            const itemFilter = { ...approvedMatchFilter };
            if (selectedItem) {
                itemFilter.itemName = selectedItem;
            }
            if (selectedCategory) {
                itemFilter.itemCategory = selectedCategory;
            }

            const [approvedAggregations, approvedRequirements] = await Promise.all([
                getCampusApprovedAssetAggregations(),
                Requirement.find(itemFilter).sort({ createdAt: -1 }).lean()
            ]);

            res.render("chief-warden-approved-assets.ejs", {
                user: req.session.user,
                aggregations: approvedAggregations,
                requirements: approvedRequirements,
                selectedItem: selectedItem,
                selectedCategory: selectedCategory,
                csrfToken: res.locals.csrfToken
            });
        } catch (err) {
            return next(err);
        }
    }
);

app.get(
    "/chief-warden/requirements/:id",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "chief_warden") {
            return res.redirect("/login");
        }

        try {
            const requirement = await Requirement.findById(req.params.id).lean();

            if (!requirement) {
                return res.status(404).send("Requirement not found");
            }

            res.render("chief-warden-requirement-detail.ejs", {
                user: req.session.user,
                requirement: requirement,
                csrfToken: res.locals.csrfToken
            });
        } catch (err) {
            return next(err);
        }
    }
);

app.post(
    "/chief-warden/requirements/:id/review",
    mustChangePassword,
    async (req, res, next) => {
        if (!req.session.user || req.session.user.role !== "chief_warden") {
            return res.redirect("/login");
        }

        try {
            const { action, remarks } = req.body;

            if (
                typeof action !== "string" ||
                (remarks !== undefined && typeof remarks !== "string")
            ) {
                return res.status(400).send("Invalid review action or input format");
            }

            const allowedActions = ["Approved", "Rejected"];
            if (!allowedActions.includes(action)) {
                return res.status(400).send("Invalid review action");
            }

            const nextStatus = action === "Approved" ? "Approved" : "Rejected by Chief Warden";

            const historyEntry = {
                stage: "chief_warden",
                action: action,
                reviewedBy: req.session.user.id,
                reviewerName: req.session.user.name,
                reviewerRole: req.session.user.role,
                remarks: remarks ? remarks.trim() : "",
                reviewedAt: new Date()
            };

            // Atomic conditional update ensuring the requirement can only advance once from chief_warden stage
            const updateResult = await Requirement.updateOne(
                {
                    _id: req.params.id,
                    currentStage: "chief_warden",
                    status: "Pending Chief Warden"
                },
                {
                    $set: {
                        currentStage: "completed",
                        status: nextStatus
                    },
                    $push: {
                        history: historyEntry
                    }
                }
            );

            if (updateResult.modifiedCount === 0) {
                const existing = await Requirement.findById(req.params.id);

                if (!existing) {
                    return res.status(404).send("Requirement not found");
                }

                // If already reviewed (duplicate request), redirect safely
                return res.redirect("/chief-warden/requirements/" + req.params.id);
            }

            res.redirect("/chief-warden/requirements/" + req.params.id);
        } catch (err) {
            return next(err);
        }
    }
);

app.get("/api/rooms", async (req, res, next) => {

    try {

        const rooms = await Room.find({
            hostel: {
                $in: [
                    "MVHR Hostel",
                    "SRK Hostel",
                    "Kalpana Chawla Hostel"
                ]
            }
        })
        .select("hostel roomNumber occupied capacity")
        .sort({
            hostel: 1,
            roomNumber: 1
        })
        .lean();

        const roomData = {
            "MVHR Hostel": [],
            "SRK Hostel": [],
            "Kalpana Chawla Hostel": []
        };

        rooms.forEach(room => {

            if (roomData[room.hostel]) {

                const capacity =
                    room.capacity !== undefined && room.capacity !== null
                        ? room.capacity
                        : getRoomCapacity(room.hostel, room.roomNumber);

                roomData[room.hostel].push({
                    roomNumber: room.roomNumber,
                    occupied: room.occupied,
                    capacity: capacity
                });

            }

        });

        res.json(roomData);

    } catch (err) {

        return next(err);

    }

});

// 404 Catch-all handler for undefined routes
app.use((req, res, next) => {
    next(new AppError(`The requested URL ${req.originalUrl} was not found on this server.`, 404));
});

// Centralized Global Error Handler
app.use(errorHandler(invalidCsrfTokenError));

startServer();
