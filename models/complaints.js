const mongoose = require("mongoose");

const complaintSchema = new mongoose.Schema({
    student: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },

    studentName: {
        type: String,
        required: true
    },

    hostel: {
        type: String,
        required: true,
        enum: [
            "MVHR Hostel",
            "SRK Hostel",
            "Kalpana Chawla Hostel"
        ]
    },

    roomNumber: {
        type: String,
        required: true
    },

    complaintType: {
        type: String,
        enum: ["room", "floor"],
        default: "room"
    },

    category: {
        type: String,
        required: true,
        enum: [
            "Electrical",
            "Plumbing",
            "Cleaning",
            "Food",
            "Internet",
            "Furniture",
            "Other"
        ]
    },

    title: {
        type: String,
        required: true
    },

    description: {
        type: String,
        required: true
    },

    status: {
        type: String,
        enum: [
            "Pending",
            "In Progress",
            "Resolved",
            "Rejected"
        ],
        default: "Pending"
    },

    createdAt: {
        type: Date,
        default: Date.now
    }
});

complaintSchema.index({ student: 1, createdAt: -1 });
complaintSchema.index({ hostel: 1, roomNumber: 1 });
complaintSchema.index({ hostel: 1, createdAt: -1 });
complaintSchema.index({ hostel: 1, status: 1, createdAt: -1 });
complaintSchema.index({ hostel: 1, complaintType: 1, status: 1, createdAt: -1 });
complaintSchema.index({ status: 1, createdAt: -1 });
complaintSchema.index({ createdAt: -1 });

const Complaint = mongoose.model("Complaint", complaintSchema);

module.exports = Complaint;