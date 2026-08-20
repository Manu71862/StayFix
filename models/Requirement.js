const mongoose = require("mongoose");

const reviewHistorySchema = new mongoose.Schema(
    {
        stage: {
            type: String,
            enum: ["floor_coordinator", "hostel_warden", "chief_warden"],
            required: true
        },
        action: {
            type: String,
            enum: ["Approved", "Rejected"],
            required: true
        },
        reviewedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },
        reviewerName: {
            type: String,
            required: true
        },
        reviewerRole: {
            type: String,
            required: true
        },
        remarks: {
            type: String,
            trim: true,
            default: ""
        },
        reviewedAt: {
            type: Date,
            default: Date.now
        }
    },
    { _id: false }
);

const requirementSchema = new mongoose.Schema({
    student: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    },
    studentName: {
        type: String,
        required: true
    },
    studentId: {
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
    floor: {
        type: String,
        required: true
    },
    catalogueItem: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "RequirementItem"
    },
    itemName: {
        type: String,
        required: true,
        trim: true
    },
    itemCategory: {
        type: String,
        required: true,
        enum: [
            "Furniture",
            "Electrical",
            "Bedding & Mattress",
            "Fixtures & Fittings",
            "Study Supplies",
            "Other"
        ]
    },
    quantity: {
        type: Number,
        required: true,
        min: 1,
        max: 20,
        default: 1
    },
    reason: {
        type: String,
        required: true,
        trim: true
    },
    currentStage: {
        type: String,
        enum: [
            "floor_coordinator",
            "hostel_warden",
            "chief_warden",
            "completed"
        ],
        default: "floor_coordinator"
    },
    status: {
        type: String,
        enum: [
            "Pending Floor Coordinator",
            "Pending Hostel Warden",
            "Pending Chief Warden",
            "Approved",
            "Rejected by Floor Coordinator",
            "Rejected by Hostel Warden",
            "Rejected by Chief Warden"
        ],
        default: "Pending Floor Coordinator"
    },
    history: [reviewHistorySchema],
    createdAt: {
        type: Date,
        default: Date.now
    }
});

requirementSchema.index({ student: 1, createdAt: -1 });
requirementSchema.index({ hostel: 1, floor: 1, createdAt: -1 });
requirementSchema.index({ hostel: 1, createdAt: -1 });
requirementSchema.index({ hostel: 1, status: 1, createdAt: -1 });
requirementSchema.index({ currentStage: 1, hostel: 1 });
requirementSchema.index({ status: 1, createdAt: -1 });

const Requirement = mongoose.model("Requirement", requirementSchema);

module.exports = Requirement;
