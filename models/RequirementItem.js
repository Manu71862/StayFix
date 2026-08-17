const mongoose = require("mongoose");

const requirementItemSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true
        },
        category: {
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
        description: {
            type: String,
            trim: true,
            default: ""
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
        floor: {
            type: String,
            required: true
        },
        isActive: {
            type: Boolean,
            default: true
        },
        maxQuantityPerRequest: {
            type: Number,
            default: 5,
            min: 1,
            max: 20
        },
        createdBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        }
    },
    {
        timestamps: true
    }
);

requirementItemSchema.index(
    { hostel: 1, floor: 1, name: 1 },
    { unique: true }
);

requirementItemSchema.index({ hostel: 1, floor: 1, isActive: 1 });

const RequirementItem = mongoose.model("RequirementItem", requirementItemSchema);

module.exports = RequirementItem;
