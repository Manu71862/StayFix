const mongoose = require("mongoose");

function getRoomCapacity(hostel, roomNumber) {
    if (hostel === "MVHR Hostel" && typeof roomNumber === "string" && roomNumber.endsWith("-A")) {
        return 1;
    }
    return 3;
}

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

        capacity: {
            type: Number,
            required: true,
            default: function() {
                return getRoomCapacity(this.hostel, this.roomNumber);
            },
            min: 1,
            max: 3
        },

        occupied: {
            type: Number,
            default: 0,
            min: 0,
            max: 3,
            validate: {
                validator: function(v) {
                    const cap = this.capacity != null ? this.capacity : getRoomCapacity(this.hostel, this.roomNumber);
                    return v <= cap;
                },
                message: props => `Occupancy (${props.value}) exceeds room capacity`
            }
        }
    },
    {
        timestamps: true
    }
);

roomSchema.statics.getCapacity = getRoomCapacity;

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

Room.getRoomCapacity = getRoomCapacity;

module.exports = Room;
module.exports.getRoomCapacity = getRoomCapacity;