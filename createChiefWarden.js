const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);

require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const User = require("./models/user.js");

async function createChiefWarden() {

    try {

        await mongoose.connect(process.env.MONGODB_URI);

        console.log("connection successful");

        const temporaryPassword =
            process.env.CHIEF_WARDEN_TEMP_PASSWORD;

        if (!temporaryPassword) {
            throw new Error(
                "CHIEF_WARDEN_TEMP_PASSWORD is not configured"
            );
        }

        const existingUser = await User.findOne({
            $or: [
                {
                    username: "chiefwarden"
                },
                {
                    email: "chiefwarden@stayfix.com"
                }
            ]
        });

        if (existingUser) {
            console.log("Chief Warden account already exists");
            return;
        }

        const hashedPassword = await bcrypt.hash(
            temporaryPassword,
            12
        );

        const newUser = new User({
            name: "Chief Warden",
            username: "chiefwarden",
            email: "chiefwarden@stayfix.com",
            password: hashedPassword,
            role: "chief_warden",
            mustChangePassword: true
        });

        await newUser.save();

        console.log("Chief Warden created");

    } catch (err) {

        console.error(
            "Failed to create Chief Warden:",
            err.message
        );

    } finally {

        await mongoose.connection.close();

    }

}

createChiefWarden();