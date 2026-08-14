const mongoose = require("mongoose");

const roomSchema = new mongoose.Schema({
    roomNumber: {
        type: String,
        required: true,
        unique: true
    },

    occupied: {
        type: Number,
        default: 0,
        min: 0,
        max: 3
    }
});

const Room = mongoose.model("Room", roomSchema);

module.exports = Room;