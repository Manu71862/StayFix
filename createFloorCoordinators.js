const dns = require("dns");
dns.setServers(["8.8.8.8", "8.8.4.4"]);

require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const User = require("./models/user.js");

async function createFloorCoordinators() {

    try {

        await mongoose.connect(process.env.MONGODB_URI);

        console.log("connection successful");

        const temporaryPassword =
            process.env.FLOOR_COORDINATOR_TEMP_PASSWORD;

        if (!temporaryPassword) {
            throw new Error(
                "FLOOR_COORDINATOR_TEMP_PASSWORD is not configured"
            );
        }

        const hashedPassword = await bcrypt.hash(
            temporaryPassword,
            12
        );

        for (let floor = 1; floor <= 9; floor++) {

            const username = "floor" + floor;
            const email = "floor" + floor + "@stayfix.com";

            const existingUser = await User.findOne({
                $or: [
                    {
                        username: username
                    },
                    {
                        email: email
                    }
                ]
            });

            if (existingUser) {
                console.log(
                    "Floor Coordinator " +
                    floor +
                    " already exists"
                );

                continue;
            }

            const newUser = new User({
                name: "Floor Coordinator " + floor,
                username: username,
                email: email,
                password: hashedPassword,
                role: "floor_coordinator",
                assignedFloor: String(floor),
                mustChangePassword: true
            });

            await newUser.save();

            console.log(
                "Floor Coordinator " +
                floor +
                " created"
            );
        }

    } catch (err) {

        console.error(
            "Failed to create Floor Coordinators:",
            err.message
        );

    } finally {

        await mongoose.connection.close();

    }

}

createFloorCoordinators();