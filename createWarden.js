const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);

require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const User = require("./models/user.js");

async function createWardens() {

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

        const hashedPassword = await bcrypt.hash(
            temporaryPassword,
            12
        );

        const wardens = [
            {
                name: "MVHR Hostel Warden",
                username: "mvhr_warden",
                email: "mvhr.warden@stayfix.com",
                hostel: "MVHR Hostel"
            },
            {
                name: "SRK Hostel Warden",
                username: "srk_warden",
                email: "srk.warden@stayfix.com",
                hostel: "SRK Hostel"
            },
            {
                name: "Kalpana Chawla Hostel Warden",
                username: "kc_warden",
                email: "kc.warden@stayfix.com",
                hostel: "Kalpana Chawla Hostel"
            }
        ];

        for (const warden of wardens) {

            const existingUser = await User.findOne({
                $or: [
                    {
                        username: warden.username
                    },
                    {
                        email: warden.email
                    },
                    {
                        role: "hostel_warden",
                        hostel: warden.hostel
                    }
                ]
            });

            if (existingUser) {
                console.log(
                    warden.name + " (" + warden.hostel + ") already exists"
                );
                continue;
            }

            const newUser = new User({
                name: warden.name,
                username: warden.username,
                email: warden.email,
                password: hashedPassword,
                role: "hostel_warden",
                hostel: warden.hostel,
                mustChangePassword: true
            });

            await newUser.save();

            console.log(
                warden.name + " created for " + warden.hostel
            );

        }

        console.log("Hostel Warden setup completed");

    } catch (err) {

        console.error(
            "Failed to create Hostel Wardens:",
            err.message
        );

    } finally {

        await mongoose.connection.close();

    }

}

createWardens();