const AppError = require("../utils/AppError");

/**
 * Checks if the incoming request expects a JSON response.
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
 * Core error handling logic.
 */
function handleRequestError(err, req, res, next, invalidCsrfTokenError) {
    // 1. Check for CSRF Errors
    const isCsrf =
        (invalidCsrfTokenError && err === invalidCsrfTokenError) ||
        err.code === "EBADCSRFTOKEN" ||
        err.name === "CsrfError" ||
        (typeof err.message === "string" && err.message.toLowerCase().includes("invalid csrf"));

    if (isCsrf) {
        if (req.accepts("html") && !isApiOrJsonRequest(req)) {
            return res.redirect("/login?expired=1");
        }
        return res.status(403).json({
            success: false,
            statusCode: 403,
            error: "Invalid or expired CSRF token. Please refresh the page and try again."
        });
    }

    // 2. Handle known Mongoose errors
    if (err.name === "CastError") {
        err = new AppError(`Invalid ${err.path}: ${err.value}`, 400);
    } else if (err.name === "ValidationError") {
        const messages = Object.values(err.errors || {}).map(e => e.message);
        err = new AppError(`Validation error: ${messages.join(", ") || err.message}`, 400);
    } else if (err.code === 11000) {
        const field = Object.keys(err.keyValue || {})[0] || "field";
        err = new AppError(`Duplicate value entered for ${field}. Please use another value.`, 400);
    }

    // 3. Determine status code and message
    let statusCode = Number(err.statusCode);
    if (!statusCode || statusCode < 400 || statusCode > 599) {
        statusCode = res.statusCode >= 400 ? res.statusCode : 500;
    }

    const isProduction = process.env.NODE_ENV === "production";
    let message = err.message || "An unexpected error occurred.";

    // 4. Server-side logging
    if (statusCode >= 500) {
        console.error(`[ERROR 500] ${req.method} ${req.originalUrl}:`, err.stack || err);
        if (isProduction && !err.isOperational) {
            message = "An internal server error occurred. Please try again later.";
        }
    } else {
        console.warn(`[WARN ${statusCode}] ${req.method} ${req.originalUrl} - ${message}`);
    }

    // 5. Respond with JSON if client expects JSON/API
    if (isApiOrJsonRequest(req)) {
        return res.status(statusCode).json({
            success: false,
            statusCode: statusCode,
            error: message,
            ...(!isProduction && { stack: err.stack })
        });
    }

    // 6. Select appropriate EJS view for browser requests
    let viewName = "500";
    if (statusCode === 400) {
        viewName = "400";
    } else if (statusCode === 401 || statusCode === 403) {
        viewName = "403";
    } else if (statusCode === 404) {
        viewName = "404";
    } else {
        viewName = "500";
    }

    const viewData = {
        statusCode: statusCode,
        message: message,
        user: req.session?.user || null,
        title: `Error ${statusCode}`
    };

    return res.status(statusCode).render(viewName, viewData, (renderErr, html) => {
        if (renderErr) {
            console.error("Failed to render error view:", renderErr);
            return res.status(statusCode).send(`
                <!DOCTYPE html>
                <html lang="en">
                <head>
                    <meta charset="UTF-8">
                    <meta name="viewport" content="width=device-width, initial-scale=1.0">
                    <title>Error ${statusCode} | StayFix</title>
                    <link href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.8/dist/css/bootstrap.min.css" rel="stylesheet">
                </head>
                <body class="bg-light d-flex align-items-center justify-content-center min-vh-100">
                    <div class="container text-center">
                        <h1 class="display-4 fw-bold text-secondary mb-3">${statusCode}</h1>
                        <p class="lead text-muted mb-4">${message}</p>
                        <a href="/" class="btn btn-primary px-4 py-2">Return to Home</a>
                    </div>
                </body>
                </html>
            `);
        }
        res.send(html);
    });
}

/**
 * Express centralized error handling middleware.
 * Can be used as app.use(errorHandler) or app.use(errorHandler(invalidCsrfTokenError))
 */
function errorHandler(errOrToken, req, res, next) {
    if (arguments.length === 4) {
        return handleRequestError(errOrToken, req, res, next, null);
    }
    const invalidCsrfTokenError = errOrToken;
    return function configuredErrorHandler(err, req, res, next) {
        return handleRequestError(err, req, res, next, invalidCsrfTokenError);
    };
}

module.exports = errorHandler;
