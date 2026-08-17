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
const session = require("express-session");
const rateLimit = require("express-rate-limit");
const cookieParser = require("cookie-parser");
const { doubleCsrf } = require("csrf-csrf");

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

async function initializeRooms() {

    const rooms = [];

    // MVHR Hostel
    // 9 floors × 16 rooms × 2 wings
    for (let floor = 1; floor <= 9; floor++) {

        for (let room = 1; room <= 16; room++) {

            const roomNumber =
                `${floor}${String(room).padStart(2, "0")}`;

            for (const section of ["A", "B"]) {

                rooms.push({
                    hostel: "MVHR Hostel",
                    roomNumber: `${roomNumber}-${section}`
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
                roomNumber: roomNumber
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
                    roomNumber: `${roomNumber}-${section}`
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

        const occupied =
            Math.min(countMap[key] || 0, 3);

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

    getSessionIdentifier: (req) => req.sessionID,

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

function isStudent(req, res, next) {
    if (!req.session.user) {
        return res.redirect("/login");
    }

    if (req.session.user.role !== "student") {
        return res.send("Access denied");
    }

    next();
}

function mustChangePassword(req, res, next) {
    if (!req.session.user) {
        return res.redirect("/login");
    }

    if (req.session.user.mustChangePassword === true) {
        return res.redirect("/change-password");
    }

    next();
}

app.get("/", (req, res) => {
    res.render("home");
});
app.get("/login", async (req, res) => {
    try {
        req.session.loginPage = true;

        await new Promise((resolve, reject) => {
            req.session.save(err => {
                if (err) reject(err);
                else resolve();
            });
        });

        const csrfToken = generateCsrfToken(req, res);

        res.render("login", {
            csrfToken: csrfToken,
            error: null,
            email: ""
        });

    } catch (err) {
        console.log(err);
        res.status(500).send("Something went wrong");
    }
});

app.get("/register", async (req, res) => {

    try {

        if (!req.session.registerPage) {

            req.session.registerPage = true;

            await new Promise((resolve, reject) => {

                req.session.save(err => {

                    if (err) {
                        reject(err);
                    } else {
                        resolve();
                    }

                });

            });
        }

        const rooms = await Room.find({
            hostel: {
                $in: [
                    "MVHR Hostel",
                    "SRK Hostel",
                    "Kalpana Chawla Hostel"
                ]
            }
            })
            .select("hostel roomNumber occupied")
            .sort({
                hostel: 1,
                roomNumber: 1
            });

        const roomData = {
            "MVHR Hostel": [],
            "SRK Hostel": [],
            "Kalpana Chawla Hostel": []
        };

        rooms.forEach(room => {

            if (roomData[room.hostel]) {

                roomData[room.hostel].push({
                    roomNumber: room.roomNumber,
                    occupied: room.occupied
                });

            }

        });

        res.render("register", {
            roomData: roomData
        });

    } catch (err) {

        console.log(err);

        res.status(500).send(
            "Something went wrong"
        );

    }

});


app.post("/register", async (req, res) => {

    try {

        const {
            name,
            studentId,
            email,
            hostel,
            roomNumber,
            username,
            password
        } = req.body;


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


        const room = await Room.findOneAndUpdate(

            {
                hostel: hostel,

                roomNumber: roomNumber,

                occupied: {
                    $lt: 3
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

        console.log(err);

        res.status(500).send(
            "Something went wrong"
        );

    }

});

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: "Too many login attempts. Please try again later."
});

app.post("/login", loginLimiter, (req, res) => {

    let {
        email,
        password
    } = req.body;

    if (!email || !password) {
        const csrfToken = generateCsrfToken(req, res);
        return res.status(400).render("login", {
            csrfToken: csrfToken,
            error: "Email/username and password are required",
            email: email || ""
        });
    }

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

            console.log(err);
            const csrfToken = generateCsrfToken(req, res);
            return res.status(500).render("login", {
                csrfToken: csrfToken,
                error: "Something went wrong",
                email: email || ""
            });

        });

    })

    .catch((err) => {

        console.log(err);
        const csrfToken = generateCsrfToken(req, res);
        return res.status(500).render("login", {
            csrfToken: csrfToken,
            error: "Something went wrong",
            email: email || ""
        });

    });

});

app.get("/forgot-password", (req, res) => {

    res.render("forgot-password", {
        csrfToken: res.locals.csrfToken
    });

});

app.post("/forgot-password", async (req, res) => {

    try {

        const {
            email
        } = req.body;


        // Check email
        if (!email) {

            return res.send(
                "Email is required"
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

        res.status(500).send(
            "Something went wrong while sending the verification code"
        );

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


app.post("/verify-reset-code", async (req, res) => {

    try {

        if (!req.session.passwordResetUserId) {
            return res.redirect("/forgot-password");
        }

        const {
            code
        } = req.body;

        if (!code) {
            return res.send(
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

        console.log(err);
        res.status(500).send(
            "Something went wrong"
        );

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

app.post("/reset-password", async (req, res) => {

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
            !newPassword ||
            !confirmPassword
        ) {
            return res.send(
                "All password fields are required"
            );
        }

        if (newPassword !== confirmPassword) {
            return res.send(
                "New passwords do not match"
            );
        }

        if (newPassword.length < 8) {
            return res.send(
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

        console.log(err);
        res.status(500).send(
            "Something went wrong"
        );

    }

});

app.get("/change-password", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    res.render("change-password", {
        resetMode: false,
        csrfToken: res.locals.csrfToken
    });

});

app.post("/change-password", async (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    try {

        const {
            currentPassword,
            newPassword,
            confirmPassword
        } = req.body;

        if (
            !currentPassword ||
            !newPassword ||
            !confirmPassword
        ) {
            return res.send("All password fields are required");
        }

        if (newPassword !== confirmPassword) {
            return res.send("New passwords do not match");
        }

        if (newPassword.length < 8) {
            return res.send(
                "New password must be at least 8 characters"
            );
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
            return res.send("Current password is incorrect");
        }

        const hashedPassword = await bcrypt.hash(
            newPassword,
            12
        );

        user.password = hashedPassword;
        user.mustChangePassword = false;

        await user.save();

        req.session.user.mustChangePassword = false;

        if (user.role === "student") {
            return res.redirect("/student/dashboard");
        } else if (user.role === "floor_coordinator") {
            return res.redirect("/floor-coordinator/dashboard");
        } else if (user.role === "hostel_warden") {
            return res.redirect("/hostel-warden/dashboard");
        } else if (user.role === "chief_warden") {
            return res.redirect("/chief-warden/dashboard");
        } else {
            return res.redirect("/");
        }

    } catch (err) {

        console.log(err);
        res.status(500).send("Something went wrong");

    }

});

app.get("/logout", (req, res) => {

    req.session.destroy((err) => {

        if (err) {
            console.log(err);
            return res.send("Logout failed");
        }

        res.redirect("/login");

    });

});

app.get(
    "/student/dashboard",
    isStudent,
    async (req, res) => {

        try {

            const complaints = await Complaint.find({
                student: req.session.user.id
            }).sort({
                createdAt: -1
            });

            const complaintCount = complaints.length;

            res.render("student-dashboard.ejs", {
                user: req.session.user,
                complaints: complaints,
                complaintCount: complaintCount
            });

        } catch (err) {

            console.log(err);
            res.send("Something went wrong");

        }

    }
);

app.get(
    "/complaints",
    isStudent,
    async (req, res) => {

        try {

            const complaints = await Complaint.find({
                student: req.session.user.id
            }).sort({
                createdAt: -1
            });

            res.render("student-complaints.ejs", {
                user: req.session.user,
                complaints: complaints
            });

        } catch (err) {

            console.log(err);
            res.send("Something went wrong");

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
    async (req, res) => {

        try {

            const {
                category,
                title,
                description
            } = req.body;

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

            const newComplaint = new Complaint({
                student: req.session.user.id,
                studentName: req.session.user.name,
                hostel: req.session.user.hostel,
                roomNumber: req.session.user.roomNumber,
                category: category,
                title: title.trim(),
                description: description.trim()
            });

            await newComplaint.save();

            console.log("complaint was saved");

            res.redirect("/student/dashboard");

        } catch (err) {

            console.log(err);
            res.send("Something went wrong");

        }

    }
);

app.get(
    "/floor-coordinator/dashboard",
    mustChangePassword,
    async (req, res) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "floor_coordinator") {
            return res.redirect("/login");
        }

        try {

            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;

            const complaints = await Complaint.find({
                hostel: hostel,
                roomNumber: {
                    $regex: "^" + floor
                }
            }).sort({
                createdAt: -1
            });

            const complaintCount = complaints.length;

            const pendingCount = complaints.filter(
                (complaint) => {
                    return complaint.status === "Pending";
                }
            ).length;

            res.render(
                "floor-coordinator-dashboard.ejs",
                {
                    user: req.session.user,
                    complaints: complaints,
                    complaintCount: complaintCount,
                    pendingCount: pendingCount
                }
            );

        } catch (err) {

            console.log(err);
            res.send("Something went wrong");

        }

    }
);
app.get(
    "/floor-coordinator/complaints/:id",
    mustChangePassword,
    async (req, res) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "floor_coordinator") {
            return res.redirect("/login");
        }

        try {

            const hostel = req.session.user.hostel;
            const floor = req.session.user.assignedFloor;

            const complaint = await Complaint.findOne({
                _id: req.params.id,
                hostel: hostel,
                roomNumber: {
                    $regex: "^" + floor
                }
            });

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

            console.log(err);
            res.status(500).send(
                "Something went wrong"
            );

        }

    }
);

app.post(
    "/floor-coordinator/complaints/:id/status",
    mustChangePassword,
    async (req, res) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "floor_coordinator") {
            return res.redirect("/login");
        }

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

            if (!allowedStatuses.includes(status)) {
                return res.status(400).send(
                    "Invalid status"
                );
            }

            const complaint = await Complaint.findOne({
                _id: req.params.id,
                hostel: hostel,
                roomNumber: {
                    $regex: "^" + floor
                }
            });

            if (!complaint) {
                return res.status(404).send(
                    "Complaint not found"
                );
            }

            complaint.status = status;

            await complaint.save();

            res.redirect(
                "/floor-coordinator/complaints/" +
                req.params.id
            );

        } catch (err) {

            console.log(err);
            res.status(500).send(
                "Something went wrong"
            );

        }

    }
);

app.get(
    "/hostel-warden/dashboard",
    mustChangePassword,
    async (req, res) => {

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

            const complaints = await Complaint.find({
                hostel: hostel
            }).sort({
                createdAt: -1
            });

            const complaintCount = complaints.length;

            const pendingCount = complaints.filter(
                (complaint) => {
                    return complaint.status === "Pending";
                }
            ).length;

            const inProgressCount = complaints.filter(
                (complaint) => {
                    return complaint.status === "In Progress";
                }
            ).length;

            const resolvedCount = complaints.filter(
                (complaint) => {
                    return complaint.status === "Resolved";
                }
            ).length;

            res.render(
                "hostel-warden-dashboard.ejs",
                {
                    user: req.session.user,
                    complaints: complaints,
                    complaintCount: complaintCount,
                    pendingCount: pendingCount,
                    inProgressCount: inProgressCount,
                    resolvedCount: resolvedCount
                }
            );

        } catch (err) {

            console.log(err);
            res.send("Something went wrong");

        }

    }
);

app.get(
    "/hostel-warden/complaints/:id",
    mustChangePassword,
    async (req, res) => {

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
            });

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

            console.log(err);
            res.status(500).send(
                "Something went wrong"
            );

        }

    }
);

app.post(
    "/hostel-warden/complaints/:id/status",
    mustChangePassword,
    async (req, res) => {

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

            if (!allowedStatuses.includes(status)) {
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

            const complaint = await Complaint.findOne({
                _id: req.params.id,
                hostel: hostel
            });

            if (!complaint) {
                return res.status(404).send(
                    "Complaint not found"
                );
            }

            complaint.status = status;
            await complaint.save();

            res.redirect(
                "/hostel-warden/complaints/" +
                req.params.id
            );

        } catch (err) {

            console.log(err);
            res.status(500).send(
                "Something went wrong"
            );

        }

    }
);

app.get(
    "/chief-warden/dashboard",
    mustChangePassword,
    async (req, res) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "chief_warden") {
            return res.redirect("/login");
        }

        try {

            const complaints = await Complaint.find({})
                .sort({
                    createdAt: -1
                });

            const complaintCount = complaints.length;

            const pendingCount = complaints.filter(
                (complaint) => {
                    return complaint.status === "Pending";
                }
            ).length;

            const inProgressCount = complaints.filter(
                (complaint) => {
                    return complaint.status === "In Progress";
                }
            ).length;

            const resolvedCount = complaints.filter(
                (complaint) => {
                    return complaint.status === "Resolved";
                }
            ).length;

            res.render(
                "chief-warden-dashboard.ejs",
                {
                    user: req.session.user,
                    complaints: complaints,
                    complaintCount: complaintCount,
                    pendingCount: pendingCount,
                    inProgressCount: inProgressCount,
                    resolvedCount: resolvedCount
                }
            );

        } catch (err) {

            console.log(err);
            res.send("Something went wrong");

        }

    }
);

app.get(
    "/chief-warden/complaints/:id",
    mustChangePassword,
    async (req, res) => {

        if (!req.session.user) {
            return res.redirect("/login");
        }

        if (req.session.user.role !== "chief_warden") {
            return res.redirect("/login");
        }

        try {

            const complaint = await Complaint.findById(
                req.params.id
            );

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

            console.log(err);
            res.status(500).send(
                "Something went wrong"
            );

        }

    }
);

app.post(
    "/chief-warden/complaints/:id/status",
    mustChangePassword,
    async (req, res) => {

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

            if (!allowedStatuses.includes(status)) {
                return res.status(400).send(
                    "Invalid status"
                );
            }

            const complaint = await Complaint.findById(
                req.params.id
            );

            if (!complaint) {
                return res.status(404).send(
                    "Complaint not found"
                );
            }

            await Complaint.findByIdAndUpdate(
                req.params.id,
                {
                    status: status
                }
            );

            res.redirect(
                "/chief-warden/complaints/" +
                req.params.id
            );

        } catch (err) {

            console.log(err);
            res.status(500).send(
                "Something went wrong"
            );

        }

    }
);

app.get("/api/rooms", async (req, res) => {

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
        .select("hostel roomNumber occupied")
        .sort({
            hostel: 1,
            roomNumber: 1
        });

        const roomData = {
            "MVHR Hostel": [],
            "SRK Hostel": [],
            "Kalpana Chawla Hostel": []
        };

        rooms.forEach(room => {

            if (roomData[room.hostel]) {

                roomData[room.hostel].push({
                    roomNumber: room.roomNumber,
                    occupied: room.occupied
                });

            }

        });

        res.json(roomData);

    } catch (err) {

        console.error("Failed to load rooms:", err);

        res.status(500).json({
            error: "Failed to load rooms"
        });

    }

});

app.use((err, req, res, next) => {
    if (
        err !== invalidCsrfTokenError ||
        !req.accepts("html")
    ) {
        return next(err);
    }

    res.status(403).type("html").send(`
        <!doctype html>
        <html lang="en">
            <head>
                <meta charset="utf-8">
                <title>Page expired</title>
            </head>
            <body>
                <h1>Page expired</h1>
                <p>Your session or form expired. Please refresh or reopen
                the page and try again.</p>
            </body>
        </html>
    `);
});

startServer();
