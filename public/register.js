document.addEventListener("DOMContentLoaded", () => {
    const hostelSelect = document.getElementById("hostel");
    const roomSelect = document.getElementById("roomNumber");

    if (!hostelSelect || !roomSelect) return;

    const roomData = window.roomData || {};

    const roomTomSelect = new TomSelect("#roomNumber", {
        create: false,
        maxOptions: null,
        placeholder: "Search your room...",
        searchField: ["value", "text"],
        allowEmptyOption: false
    });

    hostelSelect.addEventListener("change", () => {
        const selectedHostel = hostelSelect.value;

        roomTomSelect.clear();
        roomTomSelect.clearOptions();

        if (!selectedHostel || !roomData[selectedHostel]) {
            roomTomSelect.addOption({
                value: "",
                text: "Select hostel first"
            });

            roomTomSelect.setValue("");
            roomTomSelect.disable();

            return;
        }

        const rooms = roomData[selectedHostel];

        rooms.forEach((room) => {

            const roomNumber = room.roomNumber;
            const occupied = room.occupied || 0;
            const available = 3 - occupied;

            if (occupied >= 3) {
                return;
            }

            roomTomSelect.addOption({
                value: roomNumber,
                text:
                    roomNumber +
                    " — " +
                    available +
                    " seat" +
                    (available === 1 ? "" : "s") +
                    " available"
            });
        });

        roomTomSelect.enable();
        roomTomSelect.refreshOptions(false);
    });

    roomTomSelect.disable();
});