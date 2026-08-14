const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true
    },

    username: {
        type: String,
        required: true,
        unique: true
    },

    email: {
        type: String,
        required: true,
        unique: true
    },

    password: {
        type: String,
        required: true
    },

    role: {
        type: String,
        enum: ["student", "floor_coordinator", "hostel_warden", "chief_warden"],
        default: "student"
    },

    assignedFloor: {
        type: String
    },

    studentId: {
        type: String,
        unique: true,
        sparse: true
    },

    roomNumber: {
        type: String
    },

    mustChangePassword: {
        type: Boolean,
        default: false
    }
});

const User = mongoose.model("User", userSchema);

module.exports = User;