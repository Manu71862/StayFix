/**
 * Authentication and Role-Based Access Control (RBAC) Middleware for StayFix
 */

/**
 * Checks if the incoming request expects a JSON/API response.
 * @param {import("express").Request} req 
 * @returns {boolean}
 */
function isApiOrJsonRequest(req) {
    if (req.originalUrl && req.originalUrl.startsWith("/api/")) {
        return true;
    }
    if (req.xhr || req.headers["x-requested-with"] === "XMLHttpRequest") {
        return true;
    }
    const acceptHeader = req.headers.accept || "";
    if (acceptHeader.includes("application/json") && !req.accepts("html")) {
        return true;
    }
    return !req.accepts("html");
}

/**
 * Ensures that the user is authenticated in the current session.
 */
function requireAuth(req, res, next) {
    if (!req.session || !req.session.user) {
        if (isApiOrJsonRequest(req)) {
            return res.status(401).json({
                success: false,
                statusCode: 401,
                error: "Authentication required. Please log in."
            });
        }
        return res.redirect("/login");
    }
    next();
}

/**
 * Ensures that users flagged with mustChangePassword change their password before proceeding.
 */
function mustChangePassword(req, res, next) {
    if (!req.session || !req.session.user) {
        return res.redirect("/login");
    }

    if (req.session.user.mustChangePassword === true) {
        return res.redirect("/change-password");
    }

    next();
}

/**
 * Role-Based Access Control (RBAC) middleware generator.
 * Verifies authentication, enforces password change if required, and verifies authorized role.
 * 
 * - Unauthenticated requests are redirected to /login (or 401 JSON for APIs).
 * - Requests with mustChangePassword flag are redirected to /change-password.
 * - Authenticated requests with unauthorized roles receive HTTP 403 with views/403.ejs (or 403 JSON for APIs).
 * 
 * @param {...string} allowedRoles Roles permitted to access the route.
 * @returns {import("express").RequestHandler}
 */
function requireRole(...allowedRoles) {
    return function (req, res, next) {
        if (!req.session || !req.session.user) {
            if (isApiOrJsonRequest(req)) {
                return res.status(401).json({
                    success: false,
                    statusCode: 401,
                    error: "Authentication required. Please log in."
                });
            }
            return res.redirect("/login");
        }

        if (req.session.user.mustChangePassword === true) {
            return res.redirect("/change-password");
        }

        if (!allowedRoles.includes(req.session.user.role)) {
            if (isApiOrJsonRequest(req)) {
                return res.status(403).json({
                    success: false,
                    statusCode: 403,
                    error: "Access denied. Insufficient permissions."
                });
            }
            return res.status(403).render("403", {
                user: req.session.user,
                message: "You do not have permission to access this resource or perform this action.",
                title: "403 - Access Forbidden"
            });
        }

        next();
    };
}

const isStudent = requireRole("student");
const isFloorCoordinator = requireRole("floor_coordinator");
const isHostelWarden = requireRole("hostel_warden");
const isChiefWarden = requireRole("chief_warden");

module.exports = {
    requireAuth,
    mustChangePassword,
    requireRole,
    isStudent,
    isFloorCoordinator,
    isHostelWarden,
    isChiefWarden
};
