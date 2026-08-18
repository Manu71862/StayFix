document.addEventListener("DOMContentLoaded", () => {
    const togglePasswordBtn = document.getElementById("togglePassword");
    const passwordInput = document.getElementById("password");
    const togglePasswordIcon = document.getElementById("togglePasswordIcon");

    if (!togglePasswordBtn || !passwordInput) {
        return;
    }

    togglePasswordBtn.addEventListener("click", (e) => {
        e.preventDefault();

        const isPassword = passwordInput.getAttribute("type") === "password";
        const newType = isPassword ? "text" : "password";

        passwordInput.setAttribute("type", newType);

        if (togglePasswordIcon) {
            togglePasswordIcon.classList.toggle("bi-eye", !isPassword);
            togglePasswordIcon.classList.toggle("bi-eye-slash", isPassword);
        }

        togglePasswordBtn.setAttribute(
            "aria-label",
            isPassword ? "Hide password" : "Show password"
        );
    });
});
