const mongoose = require("mongoose");

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
        trim: true
    },

    username: {
        type: String,
        required: true,
        unique: true,
        trim: true
    },

    email: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true
    },

    password: {
        type: String,
        required: true
    },

    role: {
        type: String,
        enum: [
            "student",
            "floor_coordinator",
            "hostel_warden",
            "chief_warden"
        ],
        default: "student"
    },

    assignedFloor: {
        type: String
    },

    studentId: {
        type: String,
        unique: true,
        sparse: true,
        trim: true
    },

    hostel: {
        type: String,
        enum: [
            "MVHR Hostel",
            "SRK Hostel",
            "Kalpana Chawla Hostel"
        ]
    },

    roomNumber: {
        type: String,
        trim: true
    },

    mustChangePassword: {
        type: Boolean,
        default: false
    },

    resetCodeHash: {
        type: String
    },

    resetCodeExpires: {
        type: Date
    },

    resetCodeAttempts: {
        type: Number,
        default: 0
    }
});

const User = mongoose.model("User", userSchema);

module.exports = User;