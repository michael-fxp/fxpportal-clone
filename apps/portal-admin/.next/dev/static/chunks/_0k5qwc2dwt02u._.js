(()=>{"use strict";(globalThis["TURBOPACK"] || (globalThis["TURBOPACK"] = [])).push([typeof document === "object" ? document.currentScript : undefined,
"[project]/apps/portal-admin/src/components/login-form.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "LoginForm",
    ()=>LoginForm
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$index$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/index.ts [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/index.tsx [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature();
"use client";
;
;
function LoginForm() {
    _s();
    const [error, setError] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])("");
    const [loading, setLoading] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(false);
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
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("form", {
        className: "fxp-stack",
        onSubmit: submit,
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["FormField"], {
                label: "Email address",
                children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Input"], {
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
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["FormField"], {
                label: "Password",
                children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["PasswordInput"], {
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
            error && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Alert"], {
                tone: "error",
                children: error
            }, void 0, false, {
                fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                lineNumber: 1,
                columnNumber: 967
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Button"], {
                disabled: loading,
                children: loading ? "Signing in…" : "Sign in"
            }, void 0, false, {
                fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                lineNumber: 1,
                columnNumber: 1003
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("a", {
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
_s(LoginForm, "HB0xQbXmS+L8xUVUx/HqEKJ4EOg=");
_c = LoginForm;
var _c;
__turbopack_context__.k.register(_c, "LoginForm");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/index.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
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
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature(), _s1 = __turbopack_context__.k.signature(), _s2 = __turbopack_context__.k.signature(), _s3 = __turbopack_context__.k.signature(), _s4 = __turbopack_context__.k.signature();
"use client";
;
function Button({ variant = "primary", className = "", ...props }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
        className: `fxp-btn ${variant === "primary" ? "" : `fxp-btn--${variant}`} ${className}`,
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 4,
        columnNumber: 161
    }, this);
}
_c = Button;
function IconButton(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Button, {
        className: "fxp-icon-btn",
        "aria-label": props["aria-label"] || "Action",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 5,
        columnNumber: 83
    }, this);
}
_c1 = IconButton;
function FormField({ label, help, error, children }) {
    _s();
    const id = `fxp-${(0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"])().replaceAll(":", "")}`, message = help || error ? `${id}-message` : undefined, control = /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["isValidElement"])(children) ? /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cloneElement"])(children, {
        id: children.props.id || id,
        "aria-describedby": message,
        "aria-invalid": error ? true : undefined
    }) : children;
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-field",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                className: "fxp-label",
                htmlFor: id,
                children: label
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 6,
                columnNumber: 510
            }, this),
            control,
            error ? /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                id: message,
                className: "fxp-error",
                role: "alert",
                children: error
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 6,
                columnNumber: 583
            }, this) : help ? /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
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
_s(FormField, "SfBv9gYL1SFv+/FzmYWkx5gieRY=", false, function() {
    return [
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"]
    ];
});
_c2 = FormField;
function Input(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
        className: "fxp-input",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 7,
        columnNumber: 75
    }, this);
}
_c3 = Input;
function PasswordInput(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Input, {
        type: "password",
        autoComplete: "current-password",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 7,
        columnNumber: 201
    }, this);
}
_c4 = PasswordInput;
function Textarea(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("textarea", {
        className: "fxp-textarea",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 7,
        columnNumber: 354
    }, this);
}
_c5 = Textarea;
function Checkbox(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
        type: "checkbox",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 7,
        columnNumber: 481
    }, this);
}
_c6 = Checkbox;
function Select(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("select", {
        className: "fxp-select",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 8,
        columnNumber: 78
    }, this);
}
_c7 = Select;
function SearchableSelect({ options, value, onChange, label = "Search options" }) {
    _s1();
    const [query, setQuery] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])("");
    const results = options.filter((option)=>option.label.toLowerCase().includes(query.toLowerCase()));
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-stack",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Input, {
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
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Select, {
                "aria-label": `${label} results`,
                value: value,
                onChange: (event)=>onChange?.(event.target.value),
                children: results.map((option)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("option", {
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
_s1(SearchableSelect, "Cck1gl1ZARIwvGy2/c750ou8va0=");
_c8 = SearchableSelect;
function MultiSelect({ options, value = [], onChange, label = "Select options" }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("fieldset", {
        className: "fxp-choice",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("legend", {
                className: "fxp-label",
                children: label
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 8,
                columnNumber: 1030
            }, this),
            options.map((option)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                    children: [
                        /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Checkbox, {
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
_c9 = MultiSelect;
function PhoneInput(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Input, {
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
_c10 = PhoneInput;
function RadioGroup({ name, options, value, onChange }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-choice",
        children: options.map((o)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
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
_c11 = RadioGroup;
function ChoiceCard(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-choice fxp-choice--cards",
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(RadioGroup, {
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
_c12 = ChoiceCard;
function UploadDropzone({ onChange }) {
    _s2();
    const input = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null);
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-upload",
        onDragOver: (event)=>event.preventDefault(),
        onDrop: (event)=>{
            event.preventDefault();
            const file = event.dataTransfer.files[0];
            if (file) onChange?.(file);
        },
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                ref: input,
                type: "file",
                hidden: true,
                onChange: (e)=>e.target.files?.[0] && onChange?.(e.target.files[0])
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 10,
                columnNumber: 300
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Button, {
                variant: "secondary",
                type: "button",
                onClick: ()=>input.current?.click(),
                children: "Choose file"
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
                lineNumber: 10,
                columnNumber: 404
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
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
_s2(UploadDropzone, "nlIcl0voJvDyuV7TOciSdgd9B4g=");
_c13 = UploadDropzone;
function Card({ children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("section", {
        className: "fxp-card",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 11,
        columnNumber: 62
    }, this);
}
_c14 = Card;
function tabTarget(current, key, length) {
    if (key === "ArrowRight") return (current + 1) % length;
    if (key === "ArrowLeft") return (current - 1 + length) % length;
    if (key === "Home") return 0;
    if (key === "End") return length - 1;
    return current;
}
function Tabs({ tabs, active, onChange, children, id = "fxp-tabs", panelId }) {
    _s3();
    const buttons = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])([]);
    if (!tabs) return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("nav", {
        className: "fxp-row",
        "aria-label": "Sections",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 11,
        columnNumber: 612
    }, this);
    const selected = Math.max(0, tabs.findIndex((tab)=>tab.value === active));
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-row",
        role: "tablist",
        "aria-label": "Sections",
        children: tabs.map((tab, index)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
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
_s3(Tabs, "2GI+uDjqNuxdctZkIcwiblU20rc=");
_c15 = Tabs;
function Alert({ children, tone = "info" }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: `fxp-alert ${tone === "error" ? "fxp-alert--error" : ""}`,
        role: "alert",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 11,
        columnNumber: 1397
    }, this);
}
_c16 = Alert;
function Badge({ children, muted = false }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
        className: `fxp-badge ${muted ? "fxp-badge--muted" : ""}`,
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 11,
        columnNumber: 1587
    }, this);
}
_c17 = Badge;
function Progress({ value }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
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
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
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
_c18 = Progress;
function Stepper({ steps, current }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("ol", {
        className: "fxp-row",
        "aria-label": "Progress steps",
        children: steps.map((step, index)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("li", {
                "aria-current": index === current ? "step" : undefined,
                children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Badge, {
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
_c19 = Stepper;
function Dialog({ open, children, onClose }) {
    _s4();
    const ref = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useEffect"])({
        "Dialog.useEffect": ()=>{
            const dialog = ref.current;
            if (!dialog) return;
            if (open && !dialog.open) dialog.showModal();
            if (!open && dialog.open) dialog.close();
        }
    }["Dialog.useEffect"], [
        open
    ]);
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("dialog", {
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
_s4(Dialog, "8uVE59eA/r6b92xF80p7sH8rXLk=");
_c20 = Dialog;
function Drawer({ open, children, onClose }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Dialog, {
        open: open,
        onClose: onClose,
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("aside", {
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
_c21 = Drawer;
function ConfirmationDialog({ open, title, children, onClose }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Dialog, {
        open: open,
        onClose: onClose,
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
            className: "fxp-dialog__body",
            children: [
                /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("h2", {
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
_c22 = ConfirmationDialog;
function DataTable({ children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-table-wrap",
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("table", {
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
_c23 = DataTable;
function Pagination({ page, pages, onPageChange }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("nav", {
        className: "fxp-row",
        "aria-label": "Pagination",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Button, {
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
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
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
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Button, {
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
_c24 = Pagination;
function EmptyState({ children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-empty",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 12,
        columnNumber: 1602
    }, this);
}
_c25 = EmptyState;
const LoadingState = ()=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-empty",
        role: "status",
        children: "Loading…"
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 12,
        columnNumber: 1679
    }, ("TURBOPACK compile-time value", void 0));
_c26 = LoadingState;
const ErrorState = ({ children })=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Alert, {
        tone: "error",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/index.tsx",
        lineNumber: 12,
        columnNumber: 1795
    }, ("TURBOPACK compile-time value", void 0));
_c27 = ErrorState;
const Toast = Alert;
var _c, _c1, _c2, _c3, _c4, _c5, _c6, _c7, _c8, _c9, _c10, _c11, _c12, _c13, _c14, _c15, _c16, _c17, _c18, _c19, _c20, _c21, _c22, _c23, _c24, _c25, _c26, _c27;
__turbopack_context__.k.register(_c, "Button");
__turbopack_context__.k.register(_c1, "IconButton");
__turbopack_context__.k.register(_c2, "FormField");
__turbopack_context__.k.register(_c3, "Input");
__turbopack_context__.k.register(_c4, "PasswordInput");
__turbopack_context__.k.register(_c5, "Textarea");
__turbopack_context__.k.register(_c6, "Checkbox");
__turbopack_context__.k.register(_c7, "Select");
__turbopack_context__.k.register(_c8, "SearchableSelect");
__turbopack_context__.k.register(_c9, "MultiSelect");
__turbopack_context__.k.register(_c10, "PhoneInput");
__turbopack_context__.k.register(_c11, "RadioGroup");
__turbopack_context__.k.register(_c12, "ChoiceCard");
__turbopack_context__.k.register(_c13, "UploadDropzone");
__turbopack_context__.k.register(_c14, "Card");
__turbopack_context__.k.register(_c15, "Tabs");
__turbopack_context__.k.register(_c16, "Alert");
__turbopack_context__.k.register(_c17, "Badge");
__turbopack_context__.k.register(_c18, "Progress");
__turbopack_context__.k.register(_c19, "Stepper");
__turbopack_context__.k.register(_c20, "Dialog");
__turbopack_context__.k.register(_c21, "Drawer");
__turbopack_context__.k.register(_c22, "ConfirmationDialog");
__turbopack_context__.k.register(_c23, "DataTable");
__turbopack_context__.k.register(_c24, "Pagination");
__turbopack_context__.k.register(_c25, "EmptyState");
__turbopack_context__.k.register(_c26, "LoadingState");
__turbopack_context__.k.register(_c27, "ErrorState");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/index.ts [app-client] (ecmascript) <locals>", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([]);
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/index.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$tokens$2f$index$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/tokens/index.ts [app-client] (ecmascript)");
;
;
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/tokens/index.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "tokens",
    ()=>tokens
]);
const tokens = {
    canvas: "#f5f6f8",
    surface: "#ffffff",
    text: "#17191c",
    muted: "#667085",
    border: "#d8dfeb",
    action: "#cda249",
    accent: "#916b1a",
    error: "#b42336"
};
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/cjs/react-jsx-dev-runtime.development.js [app-client] (ecmascript)", ((__turbopack_context__, module, exports) => {
"use strict";

var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$build$2f$polyfills$2f$process$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = /*#__PURE__*/ __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/build/polyfills/process.js [app-client] (ecmascript)");
/**
 * @license React
 * react-jsx-dev-runtime.development.js
 *
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 */ "use strict";
"production" !== ("TURBOPACK compile-time value", "development") && function() {
    function getComponentNameFromType(type) {
        if (null == type) return null;
        if ("function" === typeof type) return type.$$typeof === REACT_CLIENT_REFERENCE ? null : type.displayName || type.name || null;
        if ("string" === typeof type) return type;
        switch(type){
            case REACT_FRAGMENT_TYPE:
                return "Fragment";
            case REACT_PROFILER_TYPE:
                return "Profiler";
            case REACT_STRICT_MODE_TYPE:
                return "StrictMode";
            case REACT_SUSPENSE_TYPE:
                return "Suspense";
            case REACT_SUSPENSE_LIST_TYPE:
                return "SuspenseList";
            case REACT_ACTIVITY_TYPE:
                return "Activity";
            case REACT_VIEW_TRANSITION_TYPE:
                return "ViewTransition";
        }
        if ("object" === typeof type) switch("number" === typeof type.tag && console.error("Received an unexpected object in getComponentNameFromType(). This is likely a bug in React. Please file an issue."), type.$$typeof){
            case REACT_PORTAL_TYPE:
                return "Portal";
            case REACT_CONTEXT_TYPE:
                return type.displayName || "Context";
            case REACT_CONSUMER_TYPE:
                return (type._context.displayName || "Context") + ".Consumer";
            case REACT_FORWARD_REF_TYPE:
                var innerType = type.render;
                type = type.displayName;
                type || (type = innerType.displayName || innerType.name || "", type = "" !== type ? "ForwardRef(" + type + ")" : "ForwardRef");
                return type;
            case REACT_MEMO_TYPE:
                return innerType = type.displayName || null, null !== innerType ? innerType : getComponentNameFromType(type.type) || "Memo";
            case REACT_LAZY_TYPE:
                innerType = type._payload;
                type = type._init;
                try {
                    return getComponentNameFromType(type(innerType));
                } catch (x) {}
        }
        return null;
    }
    function testStringCoercion(value) {
        return "" + value;
    }
    function checkKeyStringCoercion(value) {
        try {
            testStringCoercion(value);
            var JSCompiler_inline_result = !1;
        } catch (e) {
            JSCompiler_inline_result = !0;
        }
        if (JSCompiler_inline_result) {
            JSCompiler_inline_result = console;
            var JSCompiler_temp_const = JSCompiler_inline_result.error;
            var JSCompiler_inline_result$jscomp$0 = "function" === typeof Symbol && Symbol.toStringTag && value[Symbol.toStringTag] || value.constructor.name || "Object";
            JSCompiler_temp_const.call(JSCompiler_inline_result, "The provided key is an unsupported type %s. This value must be coerced to a string before using it here.", JSCompiler_inline_result$jscomp$0);
            return testStringCoercion(value);
        }
    }
    function getTaskName(type) {
        if (type === REACT_FRAGMENT_TYPE) return "<>";
        if ("object" === typeof type && null !== type && type.$$typeof === REACT_LAZY_TYPE) return "<...>";
        try {
            var name = getComponentNameFromType(type);
            return name ? "<" + name + ">" : "<...>";
        } catch (x) {
            return "<...>";
        }
    }
    function getOwner() {
        var dispatcher = ReactSharedInternals.A;
        return null === dispatcher ? null : dispatcher.getOwner();
    }
    function UnknownOwner() {
        return Error("react-stack-top-frame");
    }
    function hasValidKey(config) {
        if (hasOwnProperty.call(config, "key")) {
            var getter = Object.getOwnPropertyDescriptor(config, "key").get;
            if (getter && getter.isReactWarning) return !1;
        }
        return void 0 !== config.key;
    }
    function defineKeyPropWarningGetter(props, displayName) {
        function warnAboutAccessingKey() {
            specialPropKeyWarningShown || (specialPropKeyWarningShown = !0, console.error("%s: `key` is not a prop. Trying to access it will result in `undefined` being returned. If you need to access the same value within the child component, you should pass it as a different prop. (https://react.dev/link/special-props)", displayName));
        }
        warnAboutAccessingKey.isReactWarning = !0;
        Object.defineProperty(props, "key", {
            get: warnAboutAccessingKey,
            configurable: !0
        });
    }
    function elementRefGetterWithDeprecationWarning() {
        var componentName = getComponentNameFromType(this.type);
        didWarnAboutElementRef[componentName] || (didWarnAboutElementRef[componentName] = !0, console.error("Accessing element.ref was removed in React 19. ref is now a regular prop. It will be removed from the JSX Element type in a future release."));
        componentName = this.props.ref;
        return void 0 !== componentName ? componentName : null;
    }
    function ReactElement(type, key, props, owner, debugStack, debugTask) {
        var refProp = props.ref;
        type = {
            $$typeof: REACT_ELEMENT_TYPE,
            type: type,
            key: key,
            props: props,
            _owner: owner
        };
        null !== (void 0 !== refProp ? refProp : null) ? Object.defineProperty(type, "ref", {
            enumerable: !1,
            get: elementRefGetterWithDeprecationWarning
        }) : Object.defineProperty(type, "ref", {
            enumerable: !1,
            value: null
        });
        type._store = {};
        Object.defineProperty(type._store, "validated", {
            configurable: !1,
            enumerable: !1,
            writable: !0,
            value: 0
        });
        Object.defineProperty(type, "_debugInfo", {
            configurable: !1,
            enumerable: !1,
            writable: !0,
            value: null
        });
        Object.defineProperty(type, "_debugStack", {
            configurable: !1,
            enumerable: !1,
            writable: !0,
            value: debugStack
        });
        Object.defineProperty(type, "_debugTask", {
            configurable: !1,
            enumerable: !1,
            writable: !0,
            value: debugTask
        });
        Object.freeze && (Object.freeze(type.props), Object.freeze(type));
        return type;
    }
    function jsxDEVImpl(type, config, maybeKey, isStaticChildren, debugStack, debugTask) {
        var children = config.children;
        if (void 0 !== children) if (isStaticChildren) if (isArrayImpl(children)) {
            for(isStaticChildren = 0; isStaticChildren < children.length; isStaticChildren++)validateChildKeys(children[isStaticChildren]);
            Object.freeze && Object.freeze(children);
        } else console.error("React.jsx: Static children should always be an array. You are likely explicitly calling React.jsxs or React.jsxDEV. Use the Babel transform instead.");
        else validateChildKeys(children);
        if (hasOwnProperty.call(config, "key")) {
            children = getComponentNameFromType(type);
            var keys = Object.keys(config).filter(function(k) {
                return "key" !== k;
            });
            isStaticChildren = 0 < keys.length ? "{key: someKey, " + keys.join(": ..., ") + ": ...}" : "{key: someKey}";
            didWarnAboutKeySpread[children + isStaticChildren] || (keys = 0 < keys.length ? "{" + keys.join(": ..., ") + ": ...}" : "{}", console.error('A props object containing a "key" prop is being spread into JSX:\n  let props = %s;\n  <%s {...props} />\nReact keys must be passed directly to JSX without using spread:\n  let props = %s;\n  <%s key={someKey} {...props} />', isStaticChildren, children, keys, children), didWarnAboutKeySpread[children + isStaticChildren] = !0);
        }
        children = null;
        void 0 !== maybeKey && (checkKeyStringCoercion(maybeKey), children = "" + maybeKey);
        hasValidKey(config) && (checkKeyStringCoercion(config.key), children = "" + config.key);
        if ("key" in config) {
            maybeKey = {};
            for(var propName in config)"key" !== propName && (maybeKey[propName] = config[propName]);
        } else maybeKey = config;
        children && defineKeyPropWarningGetter(maybeKey, "function" === typeof type ? type.displayName || type.name || "Unknown" : type);
        return ReactElement(type, children, maybeKey, getOwner(), debugStack, debugTask);
    }
    function validateChildKeys(node) {
        isValidElement(node) ? node._store && (node._store.validated = 1) : "object" === typeof node && null !== node && node.$$typeof === REACT_LAZY_TYPE && ("fulfilled" === node._payload.status ? isValidElement(node._payload.value) && node._payload.value._store && (node._payload.value._store.validated = 1) : node._store && (node._store.validated = 1));
    }
    function isValidElement(object) {
        return "object" === typeof object && null !== object && object.$$typeof === REACT_ELEMENT_TYPE;
    }
    var React = __turbopack_context__.r("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)"), REACT_ELEMENT_TYPE = Symbol.for("react.transitional.element"), REACT_PORTAL_TYPE = Symbol.for("react.portal"), REACT_FRAGMENT_TYPE = Symbol.for("react.fragment"), REACT_STRICT_MODE_TYPE = Symbol.for("react.strict_mode"), REACT_PROFILER_TYPE = Symbol.for("react.profiler"), REACT_CONSUMER_TYPE = Symbol.for("react.consumer"), REACT_CONTEXT_TYPE = Symbol.for("react.context"), REACT_FORWARD_REF_TYPE = Symbol.for("react.forward_ref"), REACT_SUSPENSE_TYPE = Symbol.for("react.suspense"), REACT_SUSPENSE_LIST_TYPE = Symbol.for("react.suspense_list"), REACT_MEMO_TYPE = Symbol.for("react.memo"), REACT_LAZY_TYPE = Symbol.for("react.lazy"), REACT_ACTIVITY_TYPE = Symbol.for("react.activity"), REACT_VIEW_TRANSITION_TYPE = Symbol.for("react.view_transition"), REACT_CLIENT_REFERENCE = Symbol.for("react.client.reference"), ReactSharedInternals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE, hasOwnProperty = Object.prototype.hasOwnProperty, isArrayImpl = Array.isArray, createTask = console.createTask ? console.createTask : function() {
        return null;
    };
    React = {
        react_stack_bottom_frame: function(callStackForError) {
            return callStackForError();
        }
    };
    var specialPropKeyWarningShown;
    var didWarnAboutElementRef = {};
    var unknownOwnerDebugStack = React.react_stack_bottom_frame.bind(React, UnknownOwner)();
    var unknownOwnerDebugTask = createTask(getTaskName(UnknownOwner));
    var didWarnAboutKeySpread = {};
    exports.Fragment = REACT_FRAGMENT_TYPE;
    exports.jsxDEV = function(type, config, maybeKey, isStaticChildren) {
        var trackActualOwner = 1e4 > ReactSharedInternals.recentlyCreatedOwnerStacks++;
        if (trackActualOwner) {
            var previousStackTraceLimit = Error.stackTraceLimit;
            Error.stackTraceLimit = 10;
            var debugStackDEV = Error("react-stack-top-frame");
            Error.stackTraceLimit = previousStackTraceLimit;
        } else debugStackDEV = unknownOwnerDebugStack;
        return jsxDEVImpl(type, config, maybeKey, isStaticChildren, debugStackDEV, trackActualOwner ? createTask(getTaskName(type)) : unknownOwnerDebugTask);
    };
}();
}),
"[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)", ((__turbopack_context__, module, exports) => {
"use strict";

var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$build$2f$polyfills$2f$process$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = /*#__PURE__*/ __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/build/polyfills/process.js [app-client] (ecmascript)");
'use strict';
if ("TURBOPACK compile-time falsy", 0) //TURBOPACK unreachable
;
else {
    module.exports = __turbopack_context__.r("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/cjs/react-jsx-dev-runtime.development.js [app-client] (ecmascript)");
}
}),
]);})()

//# sourceMappingURL=_0k5qwc2dwt02u._.js.map