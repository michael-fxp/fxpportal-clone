(()=>{"use strict";module.exports = [
"[project]/apps/portal-admin/src/components/login-form.tsx [app-ssr] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "LoginForm",
    ()=>LoginForm
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/server/route-modules/app-page/vendored/ssr/react-jsx-dev-runtime.js [app-ssr] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/server/route-modules/app-page/vendored/ssr/react.js [app-ssr] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$index$2e$ts__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/index.ts [app-ssr] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/index.tsx [app-ssr] (ecmascript)");
"use client";
;
;
;
function LoginForm() {
    const [error, setError] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["useState"])("");
    const [loading, setLoading] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["useState"])(false);
    async function submit(e) {
        e.preventDefault();
        setLoading(true);
        setError("");
        const form = new FormData(e.currentTarget);
        const res = await fetch("/api/auth/sign-in/email", {
            method: "POST",
            headers: {
                "content-type": "application/json"
            },
            body: JSON.stringify({
                email: form.get("email"),
                password: form.get("password")
            })
        });
        setLoading(false);
        if (!res.ok) {
            setError("We couldn’t sign you in. Check your email and password and try again.");
            return;
        }
        location.assign("/users");
    }
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("form", {
        className: "fxp-stack",
        onSubmit: submit,
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["FormField"], {
                label: "Email address",
                children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["Input"], {
                    name: "email",
                    type: "email",
                    required: true,
                    autoComplete: "email"
                }, void 0, false, {
                    fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                    lineNumber: 1,
                    columnNumber: 802
                }, this)
            }, void 0, false, {
                fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                lineNumber: 1,
                columnNumber: 769
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["FormField"], {
                label: "Password",
                children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["PasswordInput"], {
                    name: "password",
                    required: true
                }, void 0, false, {
                    fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                    lineNumber: 1,
                    columnNumber: 906
                }, this)
            }, void 0, false, {
                fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                lineNumber: 1,
                columnNumber: 878
            }, this),
            error && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["Alert"], {
                tone: "error",
                children: error
            }, void 0, false, {
                fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                lineNumber: 1,
                columnNumber: 967
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["Button"], {
                disabled: loading,
                children: loading ? "Signing in…" : "Sign in"
            }, void 0, false, {
                fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                lineNumber: 1,
                columnNumber: 1003
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("a", {
                className: "link",
                href: "/reset-password",
                children: "Forgot password?"
            }, void 0, false, {
                fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                lineNumber: 1,
                columnNumber: 1072
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
        lineNumber: 1,
        columnNumber: 723
    }, this);
}
}),
"[project]/apps/shared/design-system/src/components/index.tsx [app-ssr] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Alert",
    ()=>Alert,
    "Badge",
    ()=>Badge,
    "Button",
    ()=>Button,
    "Card",
    ()=>Card,
    "Checkbox",
    ()=>Checkbox,
    "ChoiceCard",
    ()=>ChoiceCard,
    "ConfirmationDialog",
    ()=>ConfirmationDialog,
    "DataTable",
    ()=>DataTable,
    "Dialog",
    ()=>Dialog,
    "Drawer",
    ()=>Drawer,
    "EmptyState",
    ()=>EmptyState,
    "ErrorState",
    ()=>ErrorState,
    "FormField",
    ()=>FormField,
    "IconButton",
    ()=>IconButton,
    "Input",
    ()=>Input,
    "LoadingState",
    ()=>LoadingState,
    "MultiSelect",
    ()=>MultiSelect,
    "Pagination",
    ()=>Pagination,
    "PasswordInput",
    ()=>PasswordInput,
    "PhoneInput",
    ()=>PhoneInput,
    "Progress",
    ()=>Progress,
    "RadioGroup",
    ()=>RadioGroup,
    "SearchableSelect",
    ()=>SearchableSelect,
    "Select",
    ()=>Select,
    "Stepper",
    ()=>Stepper,
    "Tabs",
    ()=>Tabs,
    "Textarea",
    ()=>Textarea,
    "Toast",
    ()=>Toast,
    "UploadDropzone",
    ()=>UploadDropzone,
    "tabTarget",
    ()=>tabTarget
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/server/route-modules/app-page/vendored/ssr/react-jsx-dev-runtime.js [app-ssr] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/server/route-modules/app-page/vendored/ssr/react.js [app-ssr] (ecmascript)");
"use client";
;
;
function Button({ variant = "primary", className = "", ...props }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
        className: `fxp-btn ${variant === "primary" ? "" : `fxp-btn--${variant}`} ${className}`,
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 4,
        columnNumber: 161
    }, this);
}
function IconButton(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Button, {
        className: "fxp-icon-btn",
        "aria-label": props["aria-label"] || "Action",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 5,
        columnNumber: 83
    }, this);
}
function FormField({ label, help, error, children }) {
    const id = `fxp-${(0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["useId"])().replaceAll(":", "")}`, message = help || error ? `${id}-message` : undefined, control = /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["isValidElement"])(children) ? /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["cloneElement"])(children, {
        id: children.props.id || id,
        "aria-describedby": message,
        "aria-invalid": error ? true : undefined
    }) : children;
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-field",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                className: "fxp-label",
                htmlFor: id,
                children: label
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 6,
                columnNumber: 510
            }, this),
            control,
            error ? /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                id: message,
                className: "fxp-error",
                role: "alert",
                children: error
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 6,
                columnNumber: 583
            }, this) : help ? /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                id: message,
                className: "fxp-help",
                children: help
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 6,
                columnNumber: 657
            }, this) : null
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 6,
        columnNumber: 483
    }, this);
}
function Input(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
        className: "fxp-input",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 7,
        columnNumber: 75
    }, this);
}
function PasswordInput(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Input, {
        type: "password",
        autoComplete: "current-password",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 7,
        columnNumber: 201
    }, this);
}
function Textarea(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("textarea", {
        className: "fxp-textarea",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 7,
        columnNumber: 354
    }, this);
}
function Checkbox(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
        type: "checkbox",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 7,
        columnNumber: 481
    }, this);
}
function Select(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("select", {
        className: "fxp-select",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 8,
        columnNumber: 78
    }, this);
}
function SearchableSelect({ options, value, onChange, label = "Search options" }) {
    const [query, setQuery] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["useState"])("");
    const results = options.filter((option)=>option.label.toLowerCase().includes(query.toLowerCase()));
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-stack",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Input, {
                "aria-label": label,
                type: "search",
                value: query,
                onChange: (event)=>setQuery(event.target.value),
                placeholder: "Search"
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 8,
                columnNumber: 490
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Select, {
                "aria-label": `${label} results`,
                value: value,
                onChange: (event)=>onChange?.(event.target.value),
                children: results.map((option)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("option", {
                        value: option.value,
                        children: option.label
                    }, option.value, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                        lineNumber: 8,
                        columnNumber: 737
                    }, this))
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 8,
                columnNumber: 613
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 8,
        columnNumber: 463
    }, this);
}
function MultiSelect({ options, value = [], onChange, label = "Select options" }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("fieldset", {
        className: "fxp-choice",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("legend", {
                className: "fxp-label",
                children: label
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 8,
                columnNumber: 1030
            }, this),
            options.map((option)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                    children: [
                        /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Checkbox, {
                            checked: value.includes(option.value),
                            onChange: (event)=>onChange?.(event.target.checked ? [
                                    ...value,
                                    option.value
                                ] : value.filter((item)=>item !== option.value))
                        }, void 0, false, {
                            fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                            lineNumber: 8,
                            columnNumber: 1123
                        }, this),
                        option.label
                    ]
                }, option.value, true, {
                    fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                    lineNumber: 8,
                    columnNumber: 1097
                }, this))
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 8,
        columnNumber: 997
    }, this);
}
function PhoneInput(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Input, {
        type: "tel",
        inputMode: "tel",
        autoComplete: "tel",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 8,
        columnNumber: 1405
    }, this);
}
function RadioGroup({ name, options, value, onChange }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-choice",
        children: options.map((o)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                        type: "radio",
                        name: name,
                        checked: value === o.value,
                        onChange: ()=>onChange?.(o.value)
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                        lineNumber: 9,
                        columnNumber: 207
                    }, this),
                    o.label
                ]
            }, o.value, true, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 9,
                columnNumber: 186
            }, this))
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 9,
        columnNumber: 142
    }, this);
}
function ChoiceCard(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-choice fxp-choice--cards",
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(RadioGroup, {
            ...props
        }, void 0, false, {
            fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
            lineNumber: 9,
            columnNumber: 449
        }, this)
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 9,
        columnNumber: 403
    }, this);
}
function UploadDropzone({ onChange }) {
    const input = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["useRef"])(null);
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-upload",
        onDragOver: (event)=>event.preventDefault(),
        onDrop: (event)=>{
            event.preventDefault();
            const file = event.dataTransfer.files[0];
            if (file) onChange?.(file);
        },
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                ref: input,
                type: "file",
                hidden: true,
                onChange: (e)=>e.target.files?.[0] && onChange?.(e.target.files[0])
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 10,
                columnNumber: 300
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Button, {
                variant: "secondary",
                type: "button",
                onClick: ()=>input.current?.click(),
                children: "Choose file"
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 10,
                columnNumber: 404
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                className: "fxp-help",
                children: "Drop a file here or choose one."
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 10,
                columnNumber: 503
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 10,
        columnNumber: 124
    }, this);
}
function Card({ children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("section", {
        className: "fxp-card",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 11,
        columnNumber: 62
    }, this);
}
function tabTarget(current, key, length) {
    if (key === "ArrowRight") return (current + 1) % length;
    if (key === "ArrowLeft") return (current - 1 + length) % length;
    if (key === "Home") return 0;
    if (key === "End") return length - 1;
    return current;
}
function Tabs({ tabs, active, onChange, children, id = "fxp-tabs", panelId }) {
    const buttons = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["useRef"])([]);
    if (!tabs) return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("nav", {
        className: "fxp-row",
        "aria-label": "Sections",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 11,
        columnNumber: 612
    }, this);
    const selected = Math.max(0, tabs.findIndex((tab)=>tab.value === active));
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-row",
        role: "tablist",
        "aria-label": "Sections",
        children: tabs.map((tab, index)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                ref: (element)=>{
                    buttons.current[index] = element;
                },
                className: "fxp-tab",
                id: `${id}-tab-${tab.value}`,
                role: "tab",
                tabIndex: index === selected ? 0 : -1,
                "aria-selected": index === selected,
                "aria-controls": panelId,
                onClick: ()=>onChange?.(tab.value),
                onKeyDown: (event)=>{
                    const next = tabTarget(index, event.key, tabs.length);
                    if (next === index) return;
                    event.preventDefault();
                    onChange?.(tabs[next].value);
                    buttons.current[next]?.focus();
                },
                children: tab.label
            }, tab.value, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 11,
                columnNumber: 835
            }, this))
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 11,
        columnNumber: 750
    }, this);
}
function Alert({ children, tone = "info" }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: `fxp-alert ${tone === "error" ? "fxp-alert--error" : ""}`,
        role: "alert",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 11,
        columnNumber: 1397
    }, this);
}
function Badge({ children, muted = false }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
        className: `fxp-badge ${muted ? "fxp-badge--muted" : ""}`,
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 11,
        columnNumber: 1587
    }, this);
}
function Progress({ value }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        "aria-label": "Progress",
        role: "progressbar",
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": value,
        style: {
            height: 7,
            background: "#edf0f5",
            borderRadius: 8
        },
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
            style: {
                height: "100%",
                width: `${value}%`,
                background: "#cda249",
                borderRadius: 8
            }
        }, void 0, false, {
            fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
            lineNumber: 11,
            columnNumber: 1885
        }, this)
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 11,
        columnNumber: 1724
    }, this);
}
function Stepper({ steps, current }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("ol", {
        className: "fxp-row",
        "aria-label": "Progress steps",
        children: steps.map((step, index)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("li", {
                "aria-current": index === current ? "step" : undefined,
                children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Badge, {
                    muted: index > current,
                    children: step
                }, void 0, false, {
                    fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                    lineNumber: 11,
                    columnNumber: 2198
                }, this)
            }, step, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 11,
                columnNumber: 2135
            }, this))
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 11,
        columnNumber: 2058
    }, this);
}
function Dialog({ open, children, onClose }) {
    const ref = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["useRef"])(null);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["useEffect"])(()=>{
        const dialog = ref.current;
        if (!dialog) return;
        if (open && !dialog.open) dialog.showModal();
        if (!open && dialog.open) dialog.close();
    }, [
        open
    ]);
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("dialog", {
        ref: ref,
        className: "fxp-dialog",
        onCancel: (event)=>{
            event.preventDefault();
            onClose?.();
        },
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 12,
        columnNumber: 295
    }, this);
}
function Drawer({ open, children, onClose }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Dialog, {
        open: open,
        onClose: onClose,
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("aside", {
            className: "fxp-drawer",
            "aria-label": "Side panel",
            children: children
        }, void 0, false, {
            fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
            lineNumber: 12,
            columnNumber: 558
        }, this)
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 12,
        columnNumber: 520
    }, this);
}
function ConfirmationDialog({ open, title, children, onClose }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Dialog, {
        open: open,
        onClose: onClose,
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
            className: "fxp-dialog__body",
            children: [
                /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("h2", {
                    children: title
                }, void 0, false, {
                    fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                    lineNumber: 12,
                    columnNumber: 852
                }, this),
                children
            ]
        }, void 0, true, {
            fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
            lineNumber: 12,
            columnNumber: 818
        }, this)
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 12,
        columnNumber: 780
    }, this);
}
function DataTable({ children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-table-wrap",
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("table", {
            className: "fxp-table",
            children: children
        }, void 0, false, {
            fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
            lineNumber: 12,
            columnNumber: 994
        }, this)
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 12,
        columnNumber: 962
    }, this);
}
function Pagination({ page, pages, onPageChange }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("nav", {
        className: "fxp-row",
        "aria-label": "Pagination",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Button, {
                variant: "secondary",
                type: "button",
                disabled: page <= 1,
                onClick: ()=>onPageChange?.(page - 1),
                children: "Previous"
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 12,
                columnNumber: 1221
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                className: "fxp-help",
                "aria-live": "polite",
                children: [
                    "Page ",
                    page,
                    " of ",
                    pages
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 12,
                columnNumber: 1336
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Button, {
                variant: "secondary",
                type: "button",
                disabled: page >= pages,
                onClick: ()=>onPageChange?.(page + 1),
                children: "Next"
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 12,
                columnNumber: 1411
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 12,
        columnNumber: 1172
    }, this);
}
function EmptyState({ children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-empty",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 12,
        columnNumber: 1602
    }, this);
}
const LoadingState = ()=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-empty",
        role: "status",
        children: "Loading…"
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 12,
        columnNumber: 1679
    }, ("TURBOPACK compile-time value", void 0));
const ErrorState = ({ children })=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$server$2f$route$2d$modules$2f$app$2d$page$2f$vendored$2f$ssr$2f$react$2d$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__["jsxDEV"])(Alert, {
        tone: "error",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 12,
        columnNumber: 1795
    }, ("TURBOPACK compile-time value", void 0));
const Toast = Alert;
}),
"[project]/apps/shared/design-system/src/index.ts [app-ssr] (ecmascript) <locals>", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([]);
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$ssr$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/index.tsx [app-ssr] (ecmascript)");
;
;
}),
"[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/server/route-modules/app-page/vendored/ssr/react-jsx-dev-runtime.js [app-ssr] (ecmascript)", ((__turbopack_context__, module, exports) => {
"use strict";

module.exports = __turbopack_context__.r("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/server/route-modules/app-page/module.compiled.js [app-ssr] (ecmascript)").vendored['react-ssr'].ReactJsxDevRuntime;
}),
];})()

//# sourceMappingURL=_1hx4-0whl0wzg._.js.map