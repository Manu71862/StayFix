const mongoose = require("mongoose");

const roomSchema = new mongoose.Schema(
    {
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

        occupied: {
            type: Number,
            default: 0,
            min: 0,
            max: 3
        }
    },
    {
        timestamps: true
    }
);

roomSchema.index(
    {
        hostel: 1,
        roomNumber: 1
    },
    {
        unique: true
    }
);

const Room = mongoose.model("Room", roomSchema);

module.exports = Room;