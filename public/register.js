document.addEventListener("DOMContentLoaded", async () => {

    const hostelSelect = document.getElementById("hostel");
    const roomSelect = document.getElementById("roomNumber");

    if (!hostelSelect || !roomSelect) {
        return;
    }

    const roomTomSelect = new TomSelect("#roomNumber", {
        create: false,
        maxOptions: null,
        placeholder: "Search your room...",
        searchField: ["value", "text"],
        allowEmptyOption: false
    });

    roomTomSelect.disable();

    let roomData = {};

    try {

        const response = await fetch("/api/rooms", {
            method: "GET",
            cache: "no-store",
            headers: {
                "Accept": "application/json"
            }
        });

        if (!response.ok) {
            throw new Error(
                `Failed to load rooms: ${response.status}`
            );
        }

        roomData = await response.json();

    } catch (error) {

        console.error("Failed to load room data:", error);

        roomTomSelect.clear();
        roomTomSelect.clearOptions();

        roomTomSelect.addOption({
            value: "",
            text: "Unable to load rooms"
        });

        roomTomSelect.setValue("");
        roomTomSelect.disable();

        return;
    }

    hostelSelect.addEventListener("change", () => {

        const selectedHostel = hostelSelect.value;

        roomTomSelect.clear();
        roomTomSelect.clearOptions();

        if (
            !selectedHostel ||
            !roomData[selectedHostel]
        ) {

            roomTomSelect.addOption({
                value: "",
                text: "Select hostel first"
            });

            roomTomSelect.setValue("");
            roomTomSelect.disable();

            return;
        }

        const rooms = roomData[selectedHostel];

        let availableRooms = 0;

        rooms.forEach(room => {

            const roomNumber = room.roomNumber;
            const occupied = Number(room.occupied) || 0;
            const available = 3 - occupied;

            if (available <= 0) {
                return;
            }

            availableRooms++;

            roomTomSelect.addOption({
                value: roomNumber,
                text:
                    `${roomNumber} — ${available} seat` +
                    `${available === 1 ? "" : "s"} available`
            });

        });

        if (availableRooms === 0) {

            roomTomSelect.addOption({
                value: "",
                text: "No rooms available"
            });

            roomTomSelect.setValue("");
            roomTomSelect.disable();

            return;
        }

        roomTomSelect.enable();
        roomTomSelect.refreshOptions(false);

    });

});
