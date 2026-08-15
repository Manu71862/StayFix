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

        const coordinators = [];

        for (let floor = 1; floor <= 9; floor++) {

            coordinators.push({
                name: "MVHR Floor Coordinator " + floor,
                username: "mvhr_floor" + floor,
                email: "mvhr.floor" + floor + "@stayfix.com",
                hostel: "MVHR Hostel",
                assignedFloor: String(floor)
            });

        }

        for (let floor = 1; floor <= 3; floor++) {

            coordinators.push({
                name: "SRK Floor Coordinator " + floor,
                username: "srk_floor" + floor,
                email: "srk.floor" + floor + "@stayfix.com",
                hostel: "SRK Hostel",
                assignedFloor: String(floor)
            });

        }

        for (let floor = 1; floor <= 4; floor++) {

            coordinators.push({
                name: "Kalpana Chawla Floor Coordinator " + floor,
                username: "kc_floor" + floor,
                email: "kc.floor" + floor + "@stayfix.com",
                hostel: "Kalpana Chawla Hostel",
                assignedFloor: String(floor)
            });

        }

        for (const coordinator of coordinators) {

            const existingUser = await User.findOne({
                $or: [
                    {
                        username: coordinator.username
                    },
                    {
                        email: coordinator.email
                    }
                ]
            });

            if (existingUser) {

                console.log(
                    coordinator.name +
                    " already exists"
                );

                continue;
            }

            const newUser = new User({
                name: coordinator.name,
                username: coordinator.username,
                email: coordinator.email,
                password: hashedPassword,
                role: "floor_coordinator",
                hostel: coordinator.hostel,
                assignedFloor: coordinator.assignedFloor,
                mustChangePassword: true
            });

            await newUser.save();

            console.log(
                coordinator.name +
                " created - " +
                coordinator.hostel +
                " - Floor " +
                coordinator.assignedFloor
            );
        }

        console.log("Floor Coordinator setup completed");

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