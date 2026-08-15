document.addEventListener("DOMContentLoaded", () => {
    const roomSelect = document.getElementById("roomNumber");

    if (!roomSelect) return;

    const roomCounts = window.roomCounts || {};

    for (let floor = 1; floor <= 9; floor++) {
        for (let room = 1; room <= 16; room++) {

            const roomNumber =
                String(floor) +
                String(room).padStart(2, "0");

            for (const wing of ["A", "B"]) {

                const fullRoomNumber =
                    roomNumber + "-" + wing;

                const count = roomCounts[fullRoomNumber] || 0;

                const option = document.createElement("option");

                option.value = fullRoomNumber;

                if (count >= 3) {
                    option.textContent =
                        fullRoomNumber + " — FULL";
                    option.disabled = true;
                } else {
                    const available = 3 - count;

                    option.textContent =
                        fullRoomNumber +
                        " — " +
                        available +
                        " seat" +
                        (available === 1 ? "" : "s") +
                        " available";
                }

                roomSelect.appendChild(option);
            }
        }
    }

    new TomSelect("#roomNumber", {
        create: false,
        maxOptions: null,
        placeholder: "Search your room...",
        searchField: ["value", "text"],
        allowEmptyOption: false
    });
});