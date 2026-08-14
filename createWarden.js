const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);

require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const User = require("./models/user.js");

async function createWarden() {

    try {

        await mongoose.connect(process.env.MONGODB_URI);

        console.log("connection successful");

        const temporaryPassword =
            process.env.WARDEN_TEMP_PASSWORD;

        if (!temporaryPassword) {
            throw new Error(
                "WARDEN_TEMP_PASSWORD is not configured"
            );
        }

        const existingUser = await User.findOne({
            $or: [
                {
                    username: "warden"
                },
                {
                    email: "warden@stayfix.com"
                }
            ]
        });

        if (existingUser) {
            console.log("Hostel Warden account already exists");
            return;
        }

        const hashedPassword = await bcrypt.hash(
            temporaryPassword,
            12
        );

        const newUser = new User({
            name: "Hostel Warden",
            username: "warden",
            email: "warden@stayfix.com",
            password: hashedPassword,
            role: "hostel_warden",
            mustChangePassword: true
        });

        await newUser.save();

        console.log("Hostel Warden created");

    } catch (err) {

        console.error(
            "Failed to create Hostel Warden:",
            err.message
        );

    } finally {

        await mongoose.connection.close();

    }

}

createWarden();