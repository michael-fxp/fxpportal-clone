(globalThis["TURBOPACK"] || (globalThis["TURBOPACK"] = [])).push([typeof document === "object" ? document.currentScript : undefined,
(()=>{"use strict";return[
"[project]/apps/portal-admin/src/components/login-form.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "LoginForm",
    ()=>LoginForm
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$index$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/index.ts [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$feedback$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/feedback.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$button$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/button.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$field$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/field.tsx [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature();
"use client";
;
;
function LoginForm() {
    _s();
    const [showPassword, setShowPassword] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(false);
    const [error, setError] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])("");
    const [loading, setLoading] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(false);
    async function submit(e) {
        e.preventDefault();
        setLoading(true);
        setError("");
        const form = new FormData(e.currentTarget);
        try {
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
            if (!res.ok) {
                setError("We couldn’t sign you in. Check your email and password and try again.");
                setLoading(false);
                return;
            }
            location.assign("/users");
        } catch  {
            setError("Unable to connect. Please try again.");
            setLoading(false);
        }
    }
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("form", {
        className: "hub-login-form",
        "aria-labelledby": "login-title",
        onSubmit: submit,
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$field$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["FormField"], {
                label: "Email address",
                children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$field$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Input"], {
                    name: "email",
                    type: "email",
                    required: true,
                    autoComplete: "username",
                    disabled: loading
                }, void 0, false, {
                    fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                    lineNumber: 34,
                    columnNumber: 9
                }, this)
            }, void 0, false, {
                fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                lineNumber: 33,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "hub-password-field",
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$field$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["FormField"], {
                        label: "Password",
                        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$field$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Input"], {
                            name: "password",
                            type: showPassword ? "text" : "password",
                            required: true,
                            autoComplete: "current-password",
                            disabled: loading
                        }, void 0, false, {
                            fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                            lineNumber: 38,
                            columnNumber: 11
                        }, this)
                    }, void 0, false, {
                        fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                        lineNumber: 37,
                        columnNumber: 9
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$button$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["IconButton"], {
                        className: "hub-password-toggle",
                        "aria-label": showPassword ? "Hide password" : "Show password",
                        "aria-pressed": showPassword,
                        onClick: ()=>setShowPassword(!showPassword),
                        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("svg", {
                            width: "19",
                            height: "19",
                            viewBox: "0 0 24 24",
                            fill: "none",
                            stroke: "currentColor",
                            strokeWidth: "1.6",
                            "aria-hidden": "true",
                            children: [
                                /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("path", {
                                    d: "M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12Z"
                                }, void 0, false, {
                                    fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                                    lineNumber: 41,
                                    columnNumber: 130
                                }, this),
                                /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("circle", {
                                    cx: "12",
                                    cy: "12",
                                    r: "3"
                                }, void 0, false, {
                                    fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                                    lineNumber: 41,
                                    columnNumber: 191
                                }, this),
                                showPassword && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("path", {
                                    d: "m3 3 18 18"
                                }, void 0, false, {
                                    fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                                    lineNumber: 41,
                                    columnNumber: 240
                                }, this)
                            ]
                        }, void 0, true, {
                            fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                            lineNumber: 41,
                            columnNumber: 11
                        }, this)
                    }, void 0, false, {
                        fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                        lineNumber: 40,
                        columnNumber: 9
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                lineNumber: 36,
                columnNumber: 7
            }, this),
            error && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$feedback$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Alert"], {
                tone: "error",
                children: error
            }, void 0, false, {
                fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                lineNumber: 44,
                columnNumber: 17
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$button$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Button"], {
                disabled: loading,
                children: loading ? "Signing in…" : "Sign in"
            }, void 0, false, {
                fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
                lineNumber: 45,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/portal-admin/src/components/login-form.tsx",
        lineNumber: 32,
        columnNumber: 5
    }, this);
}
_s(LoginForm, "k7qsrQuA1PJ5IJvxfoGmd3ay9kg=");
_c = LoginForm;
var _c;
__turbopack_context__.k.register(_c, "LoginForm");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/button-group.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "ButtonGroup",
    ()=>ButtonGroup,
    "ChoiceCard",
    ()=>ChoiceCard,
    "RadioGroup",
    ()=>RadioGroup
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$data$2f$channel$2d$icons$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/data/channel-icons.ts [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/internal.tsx [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature();
"use client";
;
;
;
// Gradient and reference ids inside the icons must be unique per group.
const scoped = (svg, id)=>svg.replace(/id="([^"]+)"/g, (_, key)=>`id="${id}-${key}"`).replace(/url\(#([^)]+)\)/g, (_, key)=>`url(#${id}-${key})`).replace(/href="#([^"]+)"/g, (_, key)=>`href="#${id}-${key}"`);
function ButtonGroup({ label, options, id: idProp, name, helper = "", required = false, error = "", value, defaultValue = "", onChange, labelHidden = false, className }) {
    _s();
    const generated = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"])(), id = idProp || "choice-" + generated.replaceAll(":", "");
    const [inner, setInner] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(defaultValue);
    const current = value ?? inner;
    const described = id + "-help " + id + "-error";
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("fieldset", {
        id: id,
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("choice-field", !!error && "is-error", className),
        "aria-describedby": described,
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("legend", {
                className: labelHidden ? "sr-only" : undefined,
                children: [
                    label,
                    required ? " (required)" : ""
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
                lineNumber: 29,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "choice-options",
                children: options.map((option)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                        className: "choice-item",
                        children: [
                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                                className: "choice-option",
                                children: [
                                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                                        type: "radio",
                                        className: "sr-only",
                                        name: name,
                                        value: option.value,
                                        required: required,
                                        disabled: option.disabled,
                                        checked: current === option.value,
                                        "aria-describedby": described,
                                        "aria-invalid": !!error,
                                        onChange: ()=>{
                                            if (value === undefined) setInner(option.value);
                                            onChange?.(option.value);
                                        }
                                    }, void 0, false, {
                                        fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
                                        lineNumber: 34,
                                        columnNumber: 15
                                    }, this),
                                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                                        className: "choice-content",
                                        children: [
                                            option.icon && __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$data$2f$channel$2d$icons$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["channelIcons"][option.icon] && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("i", {
                                                className: "channel-logo channel-logo-" + option.icon,
                                                dangerouslySetInnerHTML: {
                                                    __html: scoped(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$data$2f$channel$2d$icons$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["channelIcons"][option.icon], id)
                                                }
                                            }, void 0, false, {
                                                fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
                                                lineNumber: 38,
                                                columnNumber: 62
                                            }, this),
                                            option.label
                                        ]
                                    }, void 0, true, {
                                        fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
                                        lineNumber: 37,
                                        columnNumber: 15
                                    }, this)
                                ]
                            }, void 0, true, {
                                fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
                                lineNumber: 33,
                                columnNumber: 13
                            }, this),
                            option.url && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("a", {
                                className: "channel-link",
                                href: option.url,
                                target: "_blank",
                                rel: "noopener noreferrer",
                                "aria-label": `Open ${option.label} website in a new tab`,
                                title: `Open ${option.label} website in a new tab`,
                                dangerouslySetInnerHTML: {
                                    __html: __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$data$2f$channel$2d$icons$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["channelIcons"]["arrow-square-out"]
                                }
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
                                lineNumber: 43,
                                columnNumber: 15
                            }, this)
                        ]
                    }, option.value, true, {
                        fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
                        lineNumber: 32,
                        columnNumber: 11
                    }, this))
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
                lineNumber: 30,
                columnNumber: 7
            }, this),
            helper && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                id: id + "-help",
                className: "field-help",
                children: helper
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
                lineNumber: 50,
                columnNumber: 18
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                id: id + "-error",
                className: "field-error",
                "aria-live": "polite",
                hidden: !error,
                children: error
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
                lineNumber: 51,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
        lineNumber: 28,
        columnNumber: 5
    }, this);
}
_s(ButtonGroup, "rjiOcViyaU/v+htLI1lP8pisDnI=", false, function() {
    return [
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"]
    ];
});
_c = ButtonGroup;
function RadioGroup({ name, options, value, onChange, className }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(ButtonGroup, {
        label: name,
        labelHidden: true,
        name: name,
        options: options,
        value: value,
        onChange: onChange,
        className: className
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/button-group.tsx",
        lineNumber: 58,
        columnNumber: 10
    }, this);
}
_c1 = RadioGroup;
const ChoiceCard = RadioGroup;
var _c, _c1;
__turbopack_context__.k.register(_c, "ButtonGroup");
__turbopack_context__.k.register(_c1, "RadioGroup");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/button.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Button",
    ()=>Button,
    "IconButton",
    ()=>IconButton
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)");
;
;
const variantClass = {
    primary: "",
    secondary: "btn-outline",
    outline: "btn-outline",
    text: "btn-text",
    danger: "btn-danger"
};
const sizeClass = {
    small: "btn-sm",
    medium: "",
    large: "btn-lg"
};
function Button({ variant = "primary", size = "medium", loading = false, className, children, disabled, ...props }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("btn", variantClass[variant], sizeClass[size], className),
        disabled: disabled || loading,
        "aria-busy": loading || undefined,
        ...props,
        children: loading ? "Loading…" : children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/button.tsx",
        lineNumber: 14,
        columnNumber: 5
    }, this);
}
_c = Button;
function IconButton({ className, type = "button", ...props }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
        type: type,
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("btn", "btn-icon", className),
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/button.tsx",
        lineNumber: 22,
        columnNumber: 10
    }, this);
}
_c1 = IconButton;
var _c, _c1;
__turbopack_context__.k.register(_c, "Button");
__turbopack_context__.k.register(_c1, "IconButton");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/checkbox.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Checkbox",
    ()=>Checkbox
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature();
;
;
function Checkbox({ label, description, compact = false, wrapperClassName, className, id, ...props }) {
    _s();
    const generated = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"])(), inputId = id || "checkbox-" + generated.replaceAll(":", "");
    const labelId = inputId + "-label", descriptionId = inputId + "-description";
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("fxp-checkbox", compact && "fxp-checkbox--compact", wrapperClassName),
        htmlFor: inputId,
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                ...props,
                className: className,
                type: "checkbox",
                id: inputId,
                "aria-labelledby": labelId,
                "aria-describedby": description ? descriptionId : undefined
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/checkbox.tsx",
                lineNumber: 13,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                className: "fxp-checkbox__copy",
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                        id: labelId,
                        className: "fxp-checkbox__label",
                        children: label
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/checkbox.tsx",
                        lineNumber: 15,
                        columnNumber: 9
                    }, this),
                    description && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                        id: descriptionId,
                        className: "fxp-checkbox__description",
                        children: description
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/checkbox.tsx",
                        lineNumber: 16,
                        columnNumber: 25
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/checkbox.tsx",
                lineNumber: 14,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/checkbox.tsx",
        lineNumber: 12,
        columnNumber: 5
    }, this);
}
_s(Checkbox, "xj6qDVBfPUN+LMCs/Ihq6BN2FT0=", false, function() {
    return [
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"]
    ];
});
_c = Checkbox;
var _c;
__turbopack_context__.k.register(_c, "Checkbox");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/compat.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "MultiSelect",
    ()=>MultiSelect,
    "SearchableSelect",
    ()=>SearchableSelect
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$dropdown$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/dropdown.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$selection$2d$dropdown$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/selection-dropdown.tsx [app-client] (ecmascript)");
"use client";
;
;
;
function MultiSelect({ options, value = [], onChange, label = "Select options", limit = options.length }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$selection$2d$dropdown$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["SelectionDropdown"], {
        multiple: true,
        label: label,
        options: options,
        value: value,
        maxSelections: limit,
        onChange: (next)=>onChange?.(next)
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/compat.tsx",
        lineNumber: 8,
        columnNumber: 10
    }, this);
}
_c = MultiSelect;
function SearchableSelect({ options, value, onChange, label = "Search options", placeholder = "Choose an option" }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$dropdown$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Dropdown"], {
        options: options,
        value: value ?? "",
        onChange: onChange,
        placeholder: placeholder,
        "aria-label": label
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/compat.tsx",
        lineNumber: 13,
        columnNumber: 10
    }, this);
}
_c1 = SearchableSelect;
var _c, _c1;
__turbopack_context__.k.register(_c, "MultiSelect");
__turbopack_context__.k.register(_c1, "SearchableSelect");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/dropdown.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Dropdown",
    ()=>Dropdown
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/internal.tsx [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature();
"use client";
;
;
function Dropdown({ options, id: idProp, name, value, defaultValue = "", onChange, placeholder = "Select an option", required = false, disabled = false, className, ...aria }) {
    _s();
    const generated = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"])(), id = idProp || "dropdown-" + generated.replaceAll(":", "");
    const items = (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["normalizeOptions"])(options);
    const [inner, setInner] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(defaultValue);
    const current = value ?? inner;
    const [open, setOpen] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(false), [index, setIndex] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(-1), [labelId, setLabelId] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])();
    const root = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), select = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), trigger = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), menu = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null);
    const search = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])({
        text: "",
        timer: 0
    });
    const selectable = items.map((item, position)=>({
            ...item,
            position
        })).filter((item)=>!item.disabled);
    const selected = items.find((item)=>item.value === current);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["useFloatingMenu"])(open, trigger, menu, 240, 300);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["useOutside"])(open, root, {
        "Dropdown.useOutside": ()=>setOpen(false)
    }["Dropdown.useOutside"]);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useLayoutEffect"])({
        "Dropdown.useLayoutEffect": ()=>{
            const label = select.current?.labels?.[0];
            if (label) {
                if (!label.id) label.id = id + "-label";
                setLabelId(label.id);
            } else setLabelId(undefined);
        }
    }["Dropdown.useLayoutEffect"]);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useEffect"])({
        "Dropdown.useEffect": ()=>{
            if (open) menu.current?.querySelector(".is-highlighted")?.scrollIntoView({
                block: "nearest"
            });
        }
    }["Dropdown.useEffect"], [
        open,
        index
    ]);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useEffect"])({
        "Dropdown.useEffect": ()=>{
            if (value !== undefined) return;
            const form = select.current?.form;
            if (!form) return;
            const reset = {
                "Dropdown.useEffect.reset": ()=>queueMicrotask({
                        "Dropdown.useEffect.reset": ()=>setInner(defaultValue)
                    }["Dropdown.useEffect.reset"])
            }["Dropdown.useEffect.reset"];
            form.addEventListener("reset", reset);
            return ({
                "Dropdown.useEffect": ()=>form.removeEventListener("reset", reset)
            })["Dropdown.useEffect"];
        }
    }["Dropdown.useEffect"], [
        value,
        defaultValue
    ]);
    function openMenu(last = false) {
        if (disabled) return;
        const at = selectable.findIndex((item)=>item.value === current);
        setIndex(at >= 0 ? selectable[at].position : last ? selectable[selectable.length - 1]?.position ?? -1 : selectable[0]?.position ?? -1);
        setOpen(true);
    }
    function move(step, absolute) {
        if (!selectable.length) return;
        const at = selectable.findIndex((item)=>item.position === index);
        const next = absolute !== undefined ? absolute : (at + step + selectable.length) % selectable.length;
        setIndex(selectable[next].position);
    }
    function choose(position) {
        const item = items[position];
        if (!item || item.disabled) return;
        setOpen(false);
        trigger.current?.focus();
        if (item.value !== current) {
            if (value === undefined) setInner(item.value);
            onChange?.(item.value);
        }
    }
    function onKeyDown(event) {
        if ([
            "ArrowDown",
            "ArrowUp",
            "Home",
            "End",
            "Enter",
            " "
        ].includes(event.key)) {
            event.preventDefault();
            if (!open) {
                openMenu(event.key === "ArrowUp");
                if (event.key === "Home") setIndex(selectable[0]?.position ?? -1);
                if (event.key === "End") setIndex(selectable[selectable.length - 1]?.position ?? -1);
                return;
            }
            if (event.key === "ArrowDown") move(1);
            else if (event.key === "ArrowUp") move(-1);
            else if (event.key === "Home") move(0, 0);
            else if (event.key === "End") move(0, selectable.length - 1);
            else if (index >= 0) choose(index);
            return;
        }
        if (event.key === "Escape" && open) {
            event.preventDefault();
            setOpen(false);
            return;
        }
        if (event.key === "Tab") {
            setOpen(false);
            return;
        }
        if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            if (!open) openMenu();
            const state = search.current;
            state.text += event.key.toLowerCase();
            window.clearTimeout(state.timer);
            state.timer = window.setTimeout(()=>{
                state.text = "";
            }, 600);
            const match = selectable.find((item)=>item.label.toLowerCase().startsWith(state.text));
            if (match) setIndex(match.position);
        }
    }
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("fxp-dropdown", className),
        ref: root,
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("select", {
                ref: select,
                className: "fxp-dropdown__native",
                id: id,
                name: name,
                required: required,
                disabled: disabled,
                tabIndex: -1,
                "aria-hidden": "true",
                "aria-describedby": aria["aria-describedby"],
                "aria-invalid": aria["aria-invalid"],
                value: current,
                onChange: ()=>{},
                onFocus: ()=>trigger.current?.focus(),
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("option", {
                        value: "",
                        children: placeholder
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/dropdown.tsx",
                        lineNumber: 102,
                        columnNumber: 9
                    }, this),
                    items.map((item)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("option", {
                            value: item.value,
                            disabled: item.disabled,
                            children: item.label
                        }, item.value, false, {
                            fileName: "[project]/apps/shared/design-system/src/components/dropdown.tsx",
                            lineNumber: 103,
                            columnNumber: 28
                        }, this))
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/dropdown.tsx",
                lineNumber: 100,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                ref: trigger,
                type: "button",
                id: id + "-trigger",
                className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("fxp-dropdown__trigger", !current && "is-placeholder"),
                role: "combobox",
                "aria-haspopup": "listbox",
                "aria-expanded": open,
                "aria-controls": id + "-menu",
                "aria-activedescendant": open && index >= 0 ? id + "-option-" + index : undefined,
                "aria-labelledby": labelId ? labelId + " " + id + "-summary" : undefined,
                "aria-label": labelId ? undefined : aria["aria-label"] || name || "Select an option",
                "aria-describedby": aria["aria-describedby"],
                "aria-invalid": aria["aria-invalid"] ?? false,
                "aria-required": required,
                disabled: disabled,
                onClick: ()=>open ? setOpen(false) : openMenu(),
                onKeyDown: onKeyDown,
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                        id: id + "-summary",
                        className: "fxp-dropdown__summary",
                        children: selected?.label || placeholder
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/dropdown.tsx",
                        lineNumber: 112,
                        columnNumber: 9
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Chevron"], {
                        className: "fxp-dropdown__arrow"
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/dropdown.tsx",
                        lineNumber: 113,
                        columnNumber: 9
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/dropdown.tsx",
                lineNumber: 105,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                ref: menu,
                id: id + "-menu",
                className: "fxp-dropdown__menu",
                role: "listbox",
                hidden: !open,
                "aria-labelledby": labelId,
                "aria-label": labelId ? undefined : aria["aria-label"] || name || "Options",
                children: open && items.map((item, position)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                        id: id + "-option-" + position,
                        role: "option",
                        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("fxp-dropdown__option", position === index && "is-highlighted"),
                        "aria-selected": item.value === current,
                        "aria-disabled": !!item.disabled,
                        onPointerDown: (event)=>event.preventDefault(),
                        onClick: ()=>choose(position),
                        children: item.label
                    }, item.value, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/dropdown.tsx",
                        lineNumber: 118,
                        columnNumber: 11
                    }, this))
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/dropdown.tsx",
                lineNumber: 115,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/dropdown.tsx",
        lineNumber: 99,
        columnNumber: 5
    }, this);
}
_s(Dropdown, "quSmhZ0gOmbSHruof2aI5SBa91g=", false, function() {
    return [
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["useFloatingMenu"],
        __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["useOutside"]
    ];
});
_c = Dropdown;
var _c;
__turbopack_context__.k.register(_c, "Dropdown");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/feedback.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Alert",
    ()=>Alert,
    "Badge",
    ()=>Badge,
    "DataTable",
    ()=>DataTable,
    "EmptyState",
    ()=>EmptyState,
    "ErrorState",
    ()=>ErrorState,
    "LoadingState",
    ()=>LoadingState,
    "Pagination",
    ()=>Pagination,
    "Toast",
    ()=>Toast
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)");
;
;
function Alert({ children, tone = "info" }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("fxp-alert", tone === "error" && "fxp-alert--error"),
        role: tone === "error" ? "alert" : "status",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/feedback.tsx",
        lineNumber: 5,
        columnNumber: 10
    }, this);
}
_c = Alert;
function Badge({ children, muted = false }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("fxp-badge", muted && "fxp-badge--muted"),
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/feedback.tsx",
        lineNumber: 7,
        columnNumber: 103
    }, this);
}
_c1 = Badge;
function DataTable({ children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-table-wrap",
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("table", {
            className: "fxp-table",
            children: children
        }, void 0, false, {
            fileName: "[project]/apps/shared/design-system/src/components/feedback.tsx",
            lineNumber: 8,
            columnNumber: 107
        }, this)
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/feedback.tsx",
        lineNumber: 8,
        columnNumber: 75
    }, this);
}
_c2 = DataTable;
function Pagination({ page, pages, onPageChange }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("nav", {
        className: "fxp-row",
        "aria-label": "Pagination",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                className: "btn btn-outline",
                type: "button",
                disabled: page <= 1,
                onClick: ()=>onPageChange?.(page - 1),
                children: "Previous"
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/feedback.tsx",
                lineNumber: 12,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                className: "field-help",
                "aria-live": "polite",
                children: [
                    "Page ",
                    page,
                    " of ",
                    pages
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/feedback.tsx",
                lineNumber: 13,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                className: "btn btn-outline",
                type: "button",
                disabled: page >= pages,
                onClick: ()=>onPageChange?.(page + 1),
                children: "Next"
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/feedback.tsx",
                lineNumber: 14,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/feedback.tsx",
        lineNumber: 11,
        columnNumber: 5
    }, this);
}
_c3 = Pagination;
function EmptyState({ children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-empty",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/feedback.tsx",
        lineNumber: 18,
        columnNumber: 76
    }, this);
}
_c4 = EmptyState;
function LoadingState() {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "fxp-empty",
        role: "status",
        children: "Loading…"
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/feedback.tsx",
        lineNumber: 19,
        columnNumber: 41
    }, this);
}
_c5 = LoadingState;
function ErrorState({ children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Alert, {
        tone: "error",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/feedback.tsx",
        lineNumber: 20,
        columnNumber: 76
    }, this);
}
_c6 = ErrorState;
const Toast = Alert;
var _c, _c1, _c2, _c3, _c4, _c5, _c6;
__turbopack_context__.k.register(_c, "Alert");
__turbopack_context__.k.register(_c1, "Badge");
__turbopack_context__.k.register(_c2, "DataTable");
__turbopack_context__.k.register(_c3, "Pagination");
__turbopack_context__.k.register(_c4, "EmptyState");
__turbopack_context__.k.register(_c5, "LoadingState");
__turbopack_context__.k.register(_c6, "ErrorState");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/field.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "CompoundField",
    ()=>CompoundField,
    "Field",
    ()=>Field,
    "FormField",
    ()=>FormField,
    "Input",
    ()=>Input,
    "PasswordInput",
    ()=>PasswordInput,
    "Select",
    ()=>Select,
    "Textarea",
    ()=>Textarea,
    "TextareaField",
    ()=>TextareaField
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/internal.tsx [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature(), _s1 = __turbopack_context__.k.signature();
"use client";
;
;
function Input(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
        lineNumber: 10,
        columnNumber: 78
    }, this);
}
_c = Input;
function PasswordInput(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Input, {
        type: "password",
        autoComplete: "current-password",
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
        lineNumber: 11,
        columnNumber: 86
    }, this);
}
_c1 = PasswordInput;
function Textarea(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("textarea", {
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
        lineNumber: 12,
        columnNumber: 87
    }, this);
}
_c2 = Textarea;
function Select(props) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("select", {
        ...props
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
        lineNumber: 13,
        columnNumber: 81
    }, this);
}
_c3 = Select;
function Field({ label, variant = "stacked", state = "default", invalid, className, disabled, ...props }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("field", variant === "inline" && "field-inline", variant === "plain" && "field-plain", state !== "default" && "is-" + state, invalid && "is-error", className),
        children: [
            label && variant !== "plain" && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                className: "field-label",
                children: label
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
                lineNumber: 25,
                columnNumber: 40
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                "aria-label": variant === "plain" ? label : undefined,
                "aria-invalid": invalid || undefined,
                disabled: disabled,
                ...props
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
                lineNumber: 26,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
        lineNumber: 24,
        columnNumber: 5
    }, this);
}
_c4 = Field;
function TextareaField({ state = "default", invalid, counter = true, maxLength, className, onChange, defaultValue, ...props }) {
    _s();
    const [length, setLength] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(String(props.value ?? defaultValue ?? "").length);
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("field", "textarea-wrap", state !== "default" && "is-" + state, invalid && "is-error", className),
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("textarea", {
                rows: 1,
                maxLength: maxLength,
                defaultValue: defaultValue,
                "aria-invalid": invalid || undefined,
                ...props,
                onChange: (event)=>{
                    setLength(event.target.value.length);
                    onChange?.(event);
                }
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
                lineNumber: 38,
                columnNumber: 7
            }, this),
            counter && maxLength !== undefined && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                className: "counter",
                children: [
                    length,
                    "/",
                    maxLength
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
                lineNumber: 39,
                columnNumber: 46
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
        lineNumber: 37,
        columnNumber: 5
    }, this);
}
_s(TextareaField, "n5eBCNLXiunB4qtXBTrSvpyh3NU=");
_c5 = TextareaField;
function CompoundField({ children, vertical = false, checkbox }) {
    const items = Array.isArray(children) ? children : [
        children
    ];
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("compound", vertical && "vertical"),
        children: items.map((child, index)=>{
            const last = index === items.length - 1;
            return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                className: checkbox && last ? "with-check" : undefined,
                children: [
                    child,
                    checkbox && last && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                        type: "checkbox",
                        ...checkbox
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
                        lineNumber: 54,
                        columnNumber: 34
                    }, this)
                ]
            }, index, true, {
                fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
                lineNumber: 52,
                columnNumber: 11
            }, this);
        })
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
        lineNumber: 48,
        columnNumber: 5
    }, this);
}
_c6 = CompoundField;
function FormField({ label, children, help, error, required = false, markOptional = false, wide = false, className }) {
    _s1();
    const id = "fxp-" + (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"])().replaceAll(":", ""), helpId = id + "-help", errorId = id + "-error";
    const describedBy = [
        help ? helpId : "",
        error ? errorId : ""
    ].filter(Boolean).join(" ") || undefined;
    const child = /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["isValidElement"])(children) ? /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cloneElement"])(children, {
        id: children.props.id || id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
        ...required ? {
            required: true
        } : {}
    }) : children;
    const forId = /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["isValidElement"])(children) ? children.props.id || id : id;
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("wizard-field", wide && "wide", className),
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                htmlFor: forId,
                children: [
                    label,
                    required ? " *" : markOptional ? " (optional)" : ""
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
                lineNumber: 88,
                columnNumber: 7
            }, this),
            child,
            help && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                id: helpId,
                className: "field-help",
                children: help
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
                lineNumber: 90,
                columnNumber: 16
            }, this),
            error && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                id: errorId,
                className: "field-error",
                role: "alert",
                children: error
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
                lineNumber: 91,
                columnNumber: 17
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/field.tsx",
        lineNumber: 87,
        columnNumber: 5
    }, this);
}
_s1(FormField, "SfBv9gYL1SFv+/FzmYWkx5gieRY=", false, function() {
    return [
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"]
    ];
});
_c7 = FormField;
var _c, _c1, _c2, _c3, _c4, _c5, _c6, _c7;
__turbopack_context__.k.register(_c, "Input");
__turbopack_context__.k.register(_c1, "PasswordInput");
__turbopack_context__.k.register(_c2, "Textarea");
__turbopack_context__.k.register(_c3, "Select");
__turbopack_context__.k.register(_c4, "Field");
__turbopack_context__.k.register(_c5, "TextareaField");
__turbopack_context__.k.register(_c6, "CompoundField");
__turbopack_context__.k.register(_c7, "FormField");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/index.ts [app-client] (ecmascript) <locals>", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([]);
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$button$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/button.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$checkbox$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/checkbox.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$field$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/field.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$dropdown$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/dropdown.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$selection$2d$dropdown$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/selection-dropdown.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$phone$2d$field$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/phone-field.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$upload$2d$dropzone$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/upload-dropzone.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$button$2d$group$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/button-group.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$wizard$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/wizard.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$surfaces$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/surfaces.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$navigation$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/navigation.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$feedback$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/feedback.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$compat$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/compat.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$logo$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/logo.tsx [app-client] (ecmascript)");
;
;
;
;
;
;
;
;
;
;
;
;
;
;
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/internal.tsx [app-client] (ecmascript) <locals>", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Chevron",
    ()=>Chevron,
    "useFloatingMenu",
    ()=>useFloatingMenu,
    "useOutside",
    ()=>useOutside
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature(), _s1 = __turbopack_context__.k.signature();
"use client";
;
;
function Chevron({ className }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("svg", {
        className: className,
        viewBox: "0 0 20 20",
        fill: "none",
        "aria-hidden": "true",
        focusable: "false",
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("path", {
            d: "m6 8 4 4 4-4",
            stroke: "currentColor",
            strokeWidth: "1.7",
            strokeLinecap: "round",
            strokeLinejoin: "round"
        }, void 0, false, {
            fileName: "[project]/apps/shared/design-system/src/components/internal.tsx",
            lineNumber: 12,
            columnNumber: 7
        }, this)
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/internal.tsx",
        lineNumber: 11,
        columnNumber: 5
    }, this);
}
_c = Chevron;
function useFloatingMenu(open, anchor, menu, flipBelow, maxHeight) {
    _s();
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useEffect"])({
        "useFloatingMenu.useEffect": ()=>{
            if (!open) return;
            const place = {
                "useFloatingMenu.useEffect.place": ()=>{
                    const anchorEl = anchor.current, menuEl = menu.current;
                    if (!anchorEl || !menuEl) return;
                    const rect = anchorEl.getBoundingClientRect(), edge = 12, gap = 6;
                    const width = document.documentElement.clientWidth, height = window.innerHeight;
                    const below = height - rect.bottom - gap - edge, above = rect.top - gap - edge;
                    const flip = below < flipBelow && above > below;
                    menuEl.style.width = Math.min(rect.width, width - edge * 2) + "px";
                    menuEl.style.left = Math.max(edge, Math.min(rect.left, width - menuEl.offsetWidth - edge)) + "px";
                    menuEl.style.maxHeight = Math.max(0, Math.min(maxHeight, flip ? above : below)) + "px";
                    menuEl.style.top = flip ? "auto" : Math.max(edge, rect.bottom + gap) + "px";
                    menuEl.style.bottom = flip ? Math.max(edge, height - rect.top + gap) + "px" : "auto";
                }
            }["useFloatingMenu.useEffect.place"];
            place();
            window.addEventListener("resize", place);
            window.addEventListener("scroll", place, true);
            return ({
                "useFloatingMenu.useEffect": ()=>{
                    window.removeEventListener("resize", place);
                    window.removeEventListener("scroll", place, true);
                }
            })["useFloatingMenu.useEffect"];
        }
    }["useFloatingMenu.useEffect"]);
}
_s(useFloatingMenu, "OD7bBpZva5O2jO+Puf00hKivP7c=");
function useOutside(active, ref, onOutside) {
    _s1();
    const callback = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(onOutside);
    callback.current = onOutside;
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useEffect"])({
        "useOutside.useEffect": ()=>{
            if (!active) return;
            const check = {
                "useOutside.useEffect.check": (event)=>{
                    if (ref.current && !ref.current.contains(event.target)) callback.current();
                }
            }["useOutside.useEffect.check"];
            document.addEventListener("pointerdown", check);
            document.addEventListener("focusin", check);
            return ({
                "useOutside.useEffect": ()=>{
                    document.removeEventListener("pointerdown", check);
                    document.removeEventListener("focusin", check);
                }
            })["useOutside.useEffect"];
        }
    }["useOutside.useEffect"], [
        active,
        ref
    ]);
}
_s1(useOutside, "YOK9fbR+RjVQC/FthLJpMERq+J8=");
var _c;
__turbopack_context__.k.register(_c, "Chevron");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/logo.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Logo",
    ()=>Logo
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__import$2e$meta__ = {
    get url () {
        return __turbopack_context__.F("apps/shared/design-system/src/components/logo.tsx");
    },
    env: {
        DEV: true,
        PROD: false,
        MODE: "development",
        BASE_URL: "/",
        SSR: false
    },
    get turbopackHot () {
        return __turbopack_context__.m.hot;
    }
};
;
const logo = new __turbopack_context__.U(__turbopack_context__.r("[project]/apps/shared/design-system/src/assets/futxperform-logo.webp (static in ecmascript, tag client)")).href;
function Logo({ alt = "FUTXPERFORM", className = "", width = 52 }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("img", {
        src: logo,
        alt: alt,
        className: ("brand-logo " + className).trim(),
        width: width,
        height: width
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/logo.tsx",
        lineNumber: 3,
        columnNumber: 10
    }, this);
}
_c = Logo;
var _c;
__turbopack_context__.k.register(_c, "Logo");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/navigation.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Progress",
    ()=>Progress,
    "Tabs",
    ()=>Tabs,
    "tabTarget",
    ()=>tabTarget
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature();
"use client";
;
function tabTarget(current, key, length) {
    if (!length) return 0;
    if (key === "ArrowRight") return (current + 1) % length;
    if (key === "ArrowLeft") return (current - 1 + length) % length;
    if (key === "Home") return 0;
    if (key === "End") return length - 1;
    return current;
}
function Tabs({ tabs, active, onChange, children, id = "fxp-tabs", panelId, label = "Sections" }) {
    _s();
    const buttons = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])([]);
    if (!tabs) return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("nav", {
        className: "fxp-row",
        "aria-label": label,
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/navigation.tsx",
        lineNumber: 19,
        columnNumber: 21
    }, this);
    const selected = Math.max(0, tabs.findIndex((tab)=>tab.value === active));
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "tabs",
        role: "tablist",
        "aria-label": label,
        children: tabs.map((tab, index)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                ref: (element)=>{
                    buttons.current[index] = element;
                },
                className: "tab",
                type: "button",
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
                fileName: "[project]/apps/shared/design-system/src/components/navigation.tsx",
                lineNumber: 24,
                columnNumber: 9
            }, this))
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/navigation.tsx",
        lineNumber: 22,
        columnNumber: 5
    }, this);
}
_s(Tabs, "2GI+uDjqNuxdctZkIcwiblU20rc=");
_c = Tabs;
function Progress({ value, label = "Progress" }) {
    const safe = Math.min(100, Math.max(0, value));
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "wizard-track",
        role: "progressbar",
        "aria-label": label,
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": safe,
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
            className: "wizard-fill",
            style: {
                width: safe + "%"
            }
        }, void 0, false, {
            fileName: "[project]/apps/shared/design-system/src/components/navigation.tsx",
            lineNumber: 44,
            columnNumber: 7
        }, this)
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/navigation.tsx",
        lineNumber: 43,
        columnNumber: 5
    }, this);
}
_c1 = Progress;
var _c, _c1;
__turbopack_context__.k.register(_c, "Tabs");
__turbopack_context__.k.register(_c1, "Progress");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/phone-field.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "PhoneField",
    ()=>PhoneField,
    "PhoneInput",
    ()=>PhoneInput,
    "validatePhone",
    ()=>validatePhone
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$data$2f$phone$2d$countries$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/data/phone-countries.ts [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature();
"use client";
;
;
const flag = (iso)=>String.fromCodePoint(...[
        ...iso.toUpperCase()
    ].map((letter)=>127397 + letter.charCodeAt(0)));
const preferred = [
    "ph",
    "us",
    "ca"
];
const strip = (value)=>value.replace(/[\s().-]/g, "");
const find = (iso)=>__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$data$2f$phone$2d$countries$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["phoneCountries"].find((country)=>country.iso === (iso || "").toLowerCase());
function validatePhone(countryIso, national, required = false) {
    const country = find(countryIso) || __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$data$2f$phone$2d$countries$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["phoneCountries"][0], digits = strip(national);
    if (!digits) return required ? "Enter your WhatsApp number." : "";
    if (!/^\d+$/.test(digits)) return "Enter digits only, without the country code.";
    if ([
        "us",
        "ca",
        "ph"
    ].includes(country.iso) && digits.length !== 10) return "Enter a 10-digit number without the country code.";
    if (!/^\+[1-9]\d{6,14}$/.test(country.code + digits)) return "Enter a valid number without the country code.";
    return "";
}
function PhoneField({ name, label, defaultCountry = "us", country: countryProp, value, defaultValue = "", help = "Select your country, then enter your number without the country code.", error = "", onCountryChange, onChange, required = false, id: idProp, className, ...inputProps }) {
    _s();
    const generated = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"])(), id = idProp || "phone-" + generated.replaceAll(":", "");
    const [countryInner, setCountry] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(find(defaultCountry) || __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$data$2f$phone$2d$countries$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["phoneCountries"][0]);
    const country = countryProp && find(countryProp) || countryInner;
    const [innerNational, setNational] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(defaultValue);
    const national = value ?? innerNational;
    const [open, setOpen] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(false), [query, setQuery] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])("");
    const root = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), trigger = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), input = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), search = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), list = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null);
    const matches = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useMemo"])({
        "PhoneField.useMemo[matches]": ()=>{
            const text = query.trim().toLowerCase();
            return [
                ...__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$data$2f$phone$2d$countries$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["phoneCountries"]
            ].sort({
                "PhoneField.useMemo[matches]": (a, b)=>{
                    const ai = preferred.indexOf(a.iso), bi = preferred.indexOf(b.iso);
                    return (ai < 0 ? 3 : ai) - (bi < 0 ? 3 : bi) || a.name.localeCompare(b.name);
                }
            }["PhoneField.useMemo[matches]"]).filter({
                "PhoneField.useMemo[matches]": (item)=>(item.name + " " + item.iso + " " + item.code).toLowerCase().includes(text)
            }["PhoneField.useMemo[matches]"]);
        }
    }["PhoneField.useMemo[matches]"], [
        query
    ]);
    const digits = strip(national), fullValue = digits ? country.code + digits : "";
    const accessibleLabel = label || inputProps["aria-label"] || "Phone number";
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useEffect"])({
        "PhoneField.useEffect": ()=>{
            if (!open) return;
            search.current?.focus();
            const outside = {
                "PhoneField.useEffect.outside": (event)=>{
                    if (root.current && !root.current.contains(event.target)) setOpen(false);
                }
            }["PhoneField.useEffect.outside"];
            document.addEventListener("pointerdown", outside);
            return ({
                "PhoneField.useEffect": ()=>document.removeEventListener("pointerdown", outside)
            })["PhoneField.useEffect"];
        }
    }["PhoneField.useEffect"], [
        open
    ]);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useEffect"])({
        "PhoneField.useEffect": ()=>{
            if (open && list.current) list.current.scrollTop = 0;
        }
    }["PhoneField.useEffect"], [
        open,
        query
    ]);
    function pick(next) {
        setCountry(next);
        onCountryChange?.(next.iso);
        setOpen(false);
        setQuery("");
        input.current?.focus();
        onChange?.({
            country: next.iso,
            national: digits,
            value: digits ? next.code + digits : ""
        });
    }
    function toggle() {
        setQuery("");
        setOpen(!open);
    }
    function onPickerKey(event) {
        if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
            trigger.current?.focus();
            return;
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const rows = [
            ...list.current?.querySelectorAll("button") ?? []
        ];
        if (!rows.length) return;
        event.preventDefault();
        let at = rows.indexOf(document.activeElement);
        at = event.key === "ArrowDown" ? (at + 1) % rows.length : at < 0 ? rows.length - 1 : (at - 1 + rows.length) % rows.length;
        rows[at].focus();
    }
    const placeholder = inputProps.placeholder ?? (country.iso === "us" ? "202 555 0147" : country.iso === "ph" ? "917 123 4567" : "Your phone number");
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "phone-component" + (className ? " " + className : ""),
        ref: root,
        onBlur: (event)=>{
            if (!event.currentTarget.contains(event.relatedTarget)) setTimeout(()=>{
                if (root.current && !root.current.contains(document.activeElement)) setOpen(false);
            }, 0);
        },
        children: [
            label && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                className: "phone-label",
                htmlFor: id,
                children: [
                    label,
                    required ? " (required)" : ""
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                lineNumber: 82,
                columnNumber: 17
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "field phone-control" + (error ? " is-error" : ""),
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                        ref: trigger,
                        type: "button",
                        className: "phone-country",
                        "aria-expanded": open,
                        "aria-haspopup": "dialog",
                        "aria-controls": id + "-picker",
                        "aria-label": accessibleLabel + " country: " + country.name + " (" + country.code + ")",
                        onClick: toggle,
                        onKeyDown: (event)=>{
                            if (event.key === "ArrowDown") {
                                event.preventDefault();
                                if (!open) toggle();
                                else search.current?.focus();
                            }
                        },
                        children: flag(country.iso) + " " + country.code + " ▾"
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                        lineNumber: 84,
                        columnNumber: 9
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                        ...inputProps,
                        ref: input,
                        id: id,
                        type: "tel",
                        name: name ? name + "_national" : undefined,
                        autoComplete: "tel-national",
                        inputMode: "tel",
                        maxLength: 22,
                        required: required,
                        placeholder: placeholder,
                        value: national,
                        "aria-invalid": error ? true : undefined,
                        "aria-describedby": [
                            inputProps["aria-describedby"],
                            help ? id + "-help" : "",
                            error ? id + "-error" : ""
                        ].filter(Boolean).join(" ") || undefined,
                        onChange: (event)=>{
                            if (value === undefined) setNational(event.target.value);
                            const next = strip(event.target.value);
                            onChange?.({
                                country: country.iso,
                                national: event.target.value,
                                value: next ? country.code + next : ""
                            });
                        }
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                        lineNumber: 89,
                        columnNumber: 9
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                lineNumber: 83,
                columnNumber: 7
            }, this),
            help && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                className: "field-help",
                id: id + "-help",
                children: help
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                lineNumber: 98,
                columnNumber: 16
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                id: id + "-error",
                className: "field-error",
                "aria-live": "polite",
                hidden: !error,
                children: error
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                lineNumber: 99,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                id: id + "-picker",
                className: "phone-picker",
                role: "dialog",
                "aria-label": accessibleLabel + " country code",
                hidden: !open,
                onKeyDown: onPickerKey,
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                        ref: search,
                        type: "search",
                        className: "phone-search",
                        placeholder: "Search country or code",
                        "aria-label": "Search country or calling code",
                        autoComplete: "off",
                        value: query,
                        onChange: (event)=>setQuery(event.target.value)
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                        lineNumber: 101,
                        columnNumber: 9
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                        className: "phone-country-list",
                        ref: list,
                        children: [
                            matches.map((item)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                                    type: "button",
                                    className: "phone-country-option",
                                    "aria-label": item.name + " " + item.code,
                                    "aria-pressed": item.iso === country.iso,
                                    onClick: ()=>pick(item),
                                    children: [
                                        /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                                            children: flag(item.iso) + "  " + item.name
                                        }, void 0, false, {
                                            fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                                            lineNumber: 105,
                                            columnNumber: 15
                                        }, this),
                                        /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("strong", {
                                            children: item.code
                                        }, void 0, false, {
                                            fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                                            lineNumber: 105,
                                            columnNumber: 63
                                        }, this)
                                    ]
                                }, item.iso, true, {
                                    fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                                    lineNumber: 104,
                                    columnNumber: 13
                                }, this)),
                            !matches.length && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                                className: "phone-empty",
                                children: "No countries found. Try a country name or calling code."
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                                lineNumber: 108,
                                columnNumber: 31
                            }, this)
                        ]
                    }, void 0, true, {
                        fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                        lineNumber: 102,
                        columnNumber: 9
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                lineNumber: 100,
                columnNumber: 7
            }, this),
            name && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                type: "hidden",
                name: name,
                value: fullValue
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
                lineNumber: 111,
                columnNumber: 16
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/phone-field.tsx",
        lineNumber: 80,
        columnNumber: 5
    }, this);
}
_s(PhoneField, "BU5pk+7My62ABSHqhcBddOBz1fs=", false, function() {
    return [
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"]
    ];
});
_c = PhoneField;
const PhoneInput = PhoneField;
var _c;
__turbopack_context__.k.register(_c, "PhoneField");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/selection-dropdown.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "SelectionDropdown",
    ()=>SelectionDropdown
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$checkbox$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/checkbox.tsx [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/internal.tsx [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature();
"use client";
;
;
;
const toList = (value)=>Array.isArray(value) ? value : value ? [
        value
    ] : [];
function SelectionDropdown({ label, options, id: idProp, name, multiple = false, maxSelections = 3, required = false, help = "", placeholder, error = "", value, defaultValue, onChange, disabledValues = [], className }) {
    _s();
    const generated = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"])(), id = idProp || "selection-" + generated.replaceAll(":", "");
    const items = (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["normalizeOptions"])(options), limit = Math.max(1, Number(maxSelections) || 3);
    const shown = placeholder ?? (multiple ? "Select options" : "Select an option");
    const [inner, setInner] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])({
        "SelectionDropdown.useState": ()=>toList(defaultValue)
    }["SelectionDropdown.useState"]);
    const known = (list)=>[
            ...new Set(list.map(String))
        ].filter((item)=>items.some((option)=>option.value === item)).slice(0, multiple ? limit : 1);
    const selected = known(value !== undefined ? toList(value) : inner);
    const [open, setOpen] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(false);
    const root = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), control = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), trigger = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), menu = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null);
    const focusFirst = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(false);
    const labelOf = (item)=>items.find((option)=>option.value === item)?.label ?? item;
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["useFloatingMenu"])(open, control, menu, 220, 280);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["useOutside"])(open, root, {
        "SelectionDropdown.useOutside": ()=>setOpen(false)
    }["SelectionDropdown.useOutside"]);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useEffect"])({
        "SelectionDropdown.useEffect": ()=>{
            if (!open) return;
            const keyboard = {
                "SelectionDropdown.useEffect.keyboard": (event)=>{
                    if (event.key === "Escape") {
                        event.preventDefault();
                        setOpen(false);
                        trigger.current?.focus();
                    }
                }
            }["SelectionDropdown.useEffect.keyboard"];
            document.addEventListener("keydown", keyboard);
            return ({
                "SelectionDropdown.useEffect": ()=>document.removeEventListener("keydown", keyboard)
            })["SelectionDropdown.useEffect"];
        }
    }["SelectionDropdown.useEffect"], [
        open
    ]);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useEffect"])({
        "SelectionDropdown.useEffect": ()=>{
            if (!open || !focusFirst.current) return;
            focusFirst.current = false;
            const inputs = [
                ...menu.current?.querySelectorAll("input[data-selection-option]") ?? []
            ];
            const target = inputs.find({
                "SelectionDropdown.useEffect": (input)=>input.checked && !input.disabled
            }["SelectionDropdown.useEffect"]) || inputs.find({
                "SelectionDropdown.useEffect": (input)=>!input.disabled
            }["SelectionDropdown.useEffect"]);
            if (target) {
                target.focus({
                    preventScroll: true
                });
                const row = target.closest(".fxp-selection__option");
                if (row && menu.current) menu.current.scrollTop = Math.max(0, row.offsetTop - (menu.current.clientHeight - row.offsetHeight) / 2);
            }
        }
    }["SelectionDropdown.useEffect"], [
        open
    ]);
    function commit(next) {
        const clean = known(next);
        if (clean.join("\u0000") === selected.join("\u0000")) return;
        if (value === undefined) setInner(clean);
        onChange?.(multiple ? [
            ...clean
        ] : clean[0] || "");
    }
    function onTriggerKey(event) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            focusFirst.current = true;
            setOpen(true);
        }
    }
    const summary = multiple ? selected.length ? selected.map(labelOf).join(", ") : shown : selected.length ? labelOf(selected[0]) : shown;
    const helpText = help || (multiple ? "Choose up to " + limit + " options." : "");
    const atLimit = multiple && selected.length >= limit;
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("fxp-selection", className),
        ref: root,
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                className: "fxp-selection__label",
                id: id + "-label",
                htmlFor: id,
                children: [
                    label,
                    required ? " *" : ""
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                lineNumber: 71,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "fxp-selection__control",
                ref: control,
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                        ref: trigger,
                        type: "button",
                        id: id,
                        className: "fxp-selection__trigger",
                        "aria-expanded": open,
                        "aria-controls": id + "-menu",
                        "aria-labelledby": id + "-label " + id + "-summary",
                        "aria-describedby": id + "-help " + id + "-error",
                        "aria-invalid": error ? true : false,
                        onClick: ()=>{
                            focusFirst.current = !open;
                            setOpen(!open);
                        },
                        onKeyDown: onTriggerKey,
                        children: [
                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                                id: id + "-summary",
                                className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("fxp-selection__summary", multiple && selected.length > 0 && "fxp-selection__summary--hidden"),
                                children: summary
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                                lineNumber: 76,
                                columnNumber: 11
                            }, this),
                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["Chevron"], {
                                className: "fxp-selection__arrow"
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                                lineNumber: 77,
                                columnNumber: 11
                            }, this)
                        ]
                    }, void 0, true, {
                        fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                        lineNumber: 73,
                        columnNumber: 9
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                        className: "fxp-selection__chips",
                        hidden: !multiple || !selected.length,
                        children: multiple && selected.map((item)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                                className: "fxp-selection__chip",
                                children: [
                                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                                        children: labelOf(item)
                                    }, void 0, false, {
                                        fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                                        lineNumber: 82,
                                        columnNumber: 15
                                    }, this),
                                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                                        type: "button",
                                        className: "fxp-selection__remove",
                                        "aria-label": "Remove " + labelOf(item),
                                        onClick: ()=>{
                                            commit(selected.filter((other)=>other !== item));
                                            trigger.current?.focus();
                                        },
                                        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("svg", {
                                            viewBox: "0 0 16 16",
                                            width: "12",
                                            height: "12",
                                            fill: "none",
                                            "aria-hidden": "true",
                                            focusable: "false",
                                            children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("path", {
                                                d: "m4 4 8 8M12 4l-8 8",
                                                stroke: "currentColor",
                                                strokeWidth: "1.75",
                                                strokeLinecap: "round"
                                            }, void 0, false, {
                                                fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                                                lineNumber: 85,
                                                columnNumber: 114
                                            }, this)
                                        }, void 0, false, {
                                            fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                                            lineNumber: 85,
                                            columnNumber: 17
                                        }, this)
                                    }, void 0, false, {
                                        fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                                        lineNumber: 83,
                                        columnNumber: 15
                                    }, this)
                                ]
                            }, item, true, {
                                fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                                lineNumber: 81,
                                columnNumber: 13
                            }, this))
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                        lineNumber: 79,
                        columnNumber: 9
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                lineNumber: 72,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                id: id + "-help",
                className: "fxp-selection__help",
                hidden: !helpText,
                children: helpText
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                lineNumber: 91,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                id: id + "-error",
                className: "fxp-selection__error",
                "aria-live": "polite",
                hidden: !error,
                children: error
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                lineNumber: 92,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                ref: menu,
                id: id + "-menu",
                className: "fxp-selection__menu",
                role: "group",
                "aria-labelledby": id + "-label",
                hidden: !open,
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                        className: "fxp-selection__status",
                        "aria-live": "polite",
                        children: multiple ? selected.length + " of " + limit + " selected" + (atLimit ? " · Remove one to choose another." : "") : "Choose one option"
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                        lineNumber: 94,
                        columnNumber: 9
                    }, this),
                    items.map((item, position)=>{
                        const checked = selected.includes(item.value);
                        const disabled = !!item.disabled || disabledValues.includes(item.value) || multiple && atLimit && !checked;
                        if (multiple) {
                            return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$checkbox$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Checkbox"], {
                                compact: true,
                                id: id + "-option-" + position,
                                label: item.label,
                                value: item.value,
                                checked: checked,
                                disabled: disabled,
                                "data-selection-option": "true",
                                wrapperClassName: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("fxp-selection__option", checked && "is-selected"),
                                onChange: (event)=>commit(event.target.checked ? [
                                        ...selected,
                                        item.value
                                    ] : selected.filter((other)=>other !== item.value))
                            }, item.value, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                                lineNumber: 100,
                                columnNumber: 15
                            }, this);
                        }
                        return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                            className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("fxp-selection__option", checked && "is-selected"),
                            children: [
                                /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                                    type: "radio",
                                    id: id + "-option-" + position,
                                    name: id + "-options",
                                    value: item.value,
                                    checked: checked,
                                    disabled: disabled,
                                    "data-selection-option": "true",
                                    onChange: ()=>{
                                        commit([
                                            item.value
                                        ]);
                                        setOpen(false);
                                        trigger.current?.focus();
                                    }
                                }, void 0, false, {
                                    fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                                    lineNumber: 107,
                                    columnNumber: 15
                                }, this),
                                /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                                    children: item.label
                                }, void 0, false, {
                                    fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                                    lineNumber: 109,
                                    columnNumber: 15
                                }, this)
                            ]
                        }, item.value, true, {
                            fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                            lineNumber: 106,
                            columnNumber: 13
                        }, this);
                    })
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                lineNumber: 93,
                columnNumber: 7
            }, this),
            name && selected.map((item)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                    type: "hidden",
                    name: name,
                    value: item
                }, item, false, {
                    fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
                    lineNumber: 114,
                    columnNumber: 37
                }, this))
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/selection-dropdown.tsx",
        lineNumber: 70,
        columnNumber: 5
    }, this);
}
_s(SelectionDropdown, "ViNI/4Vo3smmgJcBjkTA8A0YZDI=", false, function() {
    return [
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["useFloatingMenu"],
        __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__["useOutside"]
    ];
});
_c = SelectionDropdown;
var _c;
__turbopack_context__.k.register(_c, "SelectionDropdown");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/surfaces.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "Card",
    ()=>Card,
    "ConfirmationDialog",
    ()=>ConfirmationDialog,
    "Dialog",
    ()=>Dialog,
    "Drawer",
    ()=>Drawer,
    "GuideDialog",
    ()=>GuideDialog
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/internal.tsx [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature(), _s1 = __turbopack_context__.k.signature();
"use client";
;
;
function Card({ children, className }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("section", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("form-card", className),
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
        lineNumber: 8,
        columnNumber: 10
    }, this);
}
_c = Card;
function GuideDialog({ open, onClose, title = "Welcome to FUTXPERFORM", description = "Your guide to getting started and preparing your Player profile.", pdfUrl = "", note = "Opening or downloading the guide does not mark it as read.", unavailableTitle = "Welcome guide not available yet", unavailableText = "The team has not added the PDF to this preview. You can close this window and continue your application." }) {
    _s();
    const id = "guide-" + (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"])().replaceAll(":", ""), ref = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useEffect"])({
        "GuideDialog.useEffect": ()=>{
            const dialog = ref.current;
            if (!dialog) return;
            if (open && !dialog.open) dialog.showModal();
            if (!open && dialog.open) dialog.close();
        }
    }["GuideDialog.useEffect"], [
        open
    ]);
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("dialog", {
        ref: ref,
        className: "welcome-dialog",
        "aria-labelledby": id + "-title",
        "aria-describedby": id + "-description",
        onClose: onClose,
        onClick: (event)=>{
            if (event.target !== event.currentTarget) return;
            const r = event.currentTarget.getBoundingClientRect();
            if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) onClose();
        },
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "welcome-dialog-header",
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("h2", {
                        id: id + "-title",
                        children: title
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                        lineNumber: 30,
                        columnNumber: 9
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                        type: "button",
                        className: "btn btn-icon",
                        "aria-label": "Close " + title,
                        autoFocus: true,
                        onClick: onClose,
                        children: "×"
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                        lineNumber: 31,
                        columnNumber: 9
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                lineNumber: 29,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "welcome-dialog-body",
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                        id: id + "-description",
                        children: description
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                        lineNumber: 34,
                        columnNumber: 9
                    }, this),
                    pdfUrl ? /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("iframe", {
                        className: "welcome-pdf-frame",
                        title: title + " PDF",
                        src: pdfUrl
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                        lineNumber: 36,
                        columnNumber: 13
                    }, this) : /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                        className: "welcome-unavailable",
                        children: [
                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("strong", {
                                children: unavailableTitle
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                                lineNumber: 37,
                                columnNumber: 50
                            }, this),
                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                                children: unavailableText
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                                lineNumber: 37,
                                columnNumber: 85
                            }, this)
                        ]
                    }, void 0, true, {
                        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                        lineNumber: 37,
                        columnNumber: 13
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                lineNumber: 33,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "welcome-dialog-footer",
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                        children: note
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                        lineNumber: 40,
                        columnNumber: 9
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                        className: "welcome-actions",
                        children: [
                            pdfUrl ? /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("a", {
                                className: "btn btn-outline",
                                href: pdfUrl,
                                download: true,
                                target: "_blank",
                                rel: "noopener noreferrer",
                                children: "Download PDF"
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                                lineNumber: 43,
                                columnNumber: 15
                            }, this) : /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                                type: "button",
                                className: "btn btn-outline",
                                disabled: true,
                                children: "Download unavailable"
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                                lineNumber: 44,
                                columnNumber: 15
                            }, this),
                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                                type: "button",
                                className: "btn",
                                onClick: onClose,
                                children: "Close"
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                                lineNumber: 45,
                                columnNumber: 11
                            }, this)
                        ]
                    }, void 0, true, {
                        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                        lineNumber: 41,
                        columnNumber: 9
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                lineNumber: 39,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
        lineNumber: 23,
        columnNumber: 5
    }, this);
}
_s(GuideDialog, "FMd5pWbSXCpsfImpc+DhdYGZwTo=", false, function() {
    return [
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"]
    ];
});
_c1 = GuideDialog;
function Dialog({ open, children, onClose }) {
    _s1();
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
        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
        lineNumber: 61,
        columnNumber: 10
    }, this);
}
_s1(Dialog, "8uVE59eA/r6b92xF80p7sH8rXLk=");
_c2 = Dialog;
function Drawer({ open, children, onClose }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(Dialog, {
        open: open,
        onClose: onClose,
        children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("aside", {
            className: "fxp-drawer",
            "aria-label": "Side panel",
            children: children
        }, void 0, false, {
            fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
            lineNumber: 64,
            columnNumber: 48
        }, this)
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
        lineNumber: 64,
        columnNumber: 10
    }, this);
}
_c3 = Drawer;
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
                    fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
                    lineNumber: 67,
                    columnNumber: 82
                }, this),
                children
            ]
        }, void 0, true, {
            fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
            lineNumber: 67,
            columnNumber: 48
        }, this)
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/surfaces.tsx",
        lineNumber: 67,
        columnNumber: 10
    }, this);
}
_c4 = ConfirmationDialog;
var _c, _c1, _c2, _c3, _c4;
__turbopack_context__.k.register(_c, "Card");
__turbopack_context__.k.register(_c1, "GuideDialog");
__turbopack_context__.k.register(_c2, "Dialog");
__turbopack_context__.k.register(_c3, "Drawer");
__turbopack_context__.k.register(_c4, "ConfirmationDialog");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/upload-dropzone.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "UploadDropzone",
    ()=>UploadDropzone
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/index.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$internal$2e$tsx__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/internal.tsx [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)");
;
var _s = __turbopack_context__.k.signature();
"use client";
;
;
const sizeText = (bytes)=>bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / 1024 / 1024).toFixed(1) + " MB";
function UploadDropzone({ label, id: idProp, accept = "image/jpeg,image/png,image/webp", maxFiles = 1, maxBytes = 10 * 1024 * 1024, help = "", prompt = "", value, onChange, error: externalError = "", disabled = false, className }) {
    _s();
    const generated = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"])(), id = idProp || "upload-" + generated.replaceAll(":", "");
    const [inner, setInner] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])([]);
    const files = value ?? inner;
    const [message, setMessage] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(""), [dragging, setDragging] = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useState"])(false);
    const input = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), choose = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(null), depth = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useRef"])(0);
    const plainLabel = label.replace(/\s*\*$/, ""), error = message || externalError;
    const previews = (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useMemo"])({
        "UploadDropzone.useMemo[previews]": ()=>files.map({
                "UploadDropzone.useMemo[previews]": (file)=>URL.createObjectURL(file)
            }["UploadDropzone.useMemo[previews]"])
    }["UploadDropzone.useMemo[previews]"], [
        files
    ]);
    (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useEffect"])({
        "UploadDropzone.useEffect": ()=>({
                "UploadDropzone.useEffect": ()=>previews.forEach({
                        "UploadDropzone.useEffect": (url)=>URL.revokeObjectURL(url)
                    }["UploadDropzone.useEffect"])
            })["UploadDropzone.useEffect"]
    }["UploadDropzone.useEffect"], [
        previews
    ]);
    function apply(incoming, append) {
        const next = Array.from(incoming), candidate = append && maxFiles > 1 ? [
            ...files,
            ...next
        ] : next;
        const types = accept.split(",");
        if (candidate.length > maxFiles) return setMessage(maxFiles === 1 ? "Choose one image at a time." : `Choose up to ${maxFiles} photos.`);
        if (candidate.some((file)=>!types.includes(file.type) || !file.size || !/\.(jpe?g|png|webp)$/i.test(file.name))) return setMessage("Choose a valid JPG, PNG or WebP image.");
        if (candidate.some((file)=>file.size > maxBytes)) return setMessage(`Choose images up to ${Math.round(maxBytes / 1024 / 1024)} MB each.`);
        setMessage("");
        if (value === undefined) setInner(candidate);
        onChange?.(candidate);
    }
    const drop = (event)=>{
        event.preventDefault();
        depth.current = 0;
        setDragging(false);
        if (!disabled && event.dataTransfer.files.length) apply(event.dataTransfer.files, true);
    };
    const hint = /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
        id: id + "-help",
        className: "fine",
        children: help || "JPG, PNG or WebP · Up to 10 MB"
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
        lineNumber: 39,
        columnNumber: 16
    }, this);
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("upload-component", className),
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("label", {
                className: "upload-label",
                htmlFor: id,
                children: label
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                lineNumber: 43,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("input", {
                ref: input,
                type: "file",
                id: id,
                name: id,
                accept: accept,
                multiple: maxFiles > 1,
                disabled: disabled,
                className: "sr-only",
                tabIndex: -1,
                "aria-describedby": id + "-help " + id + "-error",
                "aria-invalid": !!error,
                onChange: (event)=>{
                    event.stopPropagation();
                    if (event.target.files?.length) apply(event.target.files, true);
                    event.target.value = "";
                }
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                lineNumber: 44,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("upload-zone", "fxp-dropzone", dragging && "is-dragover", !!error && "is-error"),
                onDragEnter: (event)=>{
                    event.preventDefault();
                    depth.current++;
                    setDragging(true);
                },
                onDragOver: (event)=>{
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                },
                onDragLeave: (event)=>{
                    event.preventDefault();
                    if (--depth.current <= 0) {
                        depth.current = 0;
                        setDragging(false);
                    }
                },
                onDrop: drop,
                children: [
                    files.length > 0 && hint,
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                        hidden: files.length > 0,
                        children: [
                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("svg", {
                                className: "upload-icon",
                                viewBox: "0 0 24 24",
                                fill: "none",
                                stroke: "currentColor",
                                strokeWidth: "1.3",
                                "aria-hidden": "true",
                                children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("path", {
                                    d: "M12 16V3m-5 5 5-5 5 5M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"
                                }, void 0, false, {
                                    fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                                    lineNumber: 54,
                                    columnNumber: 131
                                }, this)
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                                lineNumber: 54,
                                columnNumber: 11
                            }, this),
                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                                children: prompt || (maxFiles > 1 ? "Drag your photos here, or choose files" : "Drag your image here, or choose a file")
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                                lineNumber: 55,
                                columnNumber: 11
                            }, this),
                            files.length === 0 && hint
                        ]
                    }, void 0, true, {
                        fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                        lineNumber: 53,
                        columnNumber: 9
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                        className: "dropzone-files",
                        "aria-live": "polite",
                        children: files.map((file, index)=>/*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                                className: "file-result",
                                children: [
                                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("img", {
                                        src: previews[index],
                                        alt: plainLabel + ": " + file.name
                                    }, void 0, false, {
                                        fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                                        lineNumber: 61,
                                        columnNumber: 15
                                    }, this),
                                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                                        className: "file-details",
                                        children: [
                                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                                                className: "file-name",
                                                children: file.name
                                            }, void 0, false, {
                                                fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                                                lineNumber: 62,
                                                columnNumber: 45
                                            }, this),
                                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                                                className: "file-size",
                                                children: sizeText(file.size)
                                            }, void 0, false, {
                                                fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                                                lineNumber: 62,
                                                columnNumber: 89
                                            }, this)
                                        ]
                                    }, void 0, true, {
                                        fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                                        lineNumber: 62,
                                        columnNumber: 15
                                    }, this),
                                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                                        type: "button",
                                        className: "btn btn-icon",
                                        "aria-label": "Remove " + file.name,
                                        onClick: ()=>{
                                            apply(files.filter((_, i)=>i !== index), false);
                                            choose.current?.focus();
                                        },
                                        children: "×"
                                    }, void 0, false, {
                                        fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                                        lineNumber: 63,
                                        columnNumber: 15
                                    }, this)
                                ]
                            }, file.name + index, true, {
                                fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                                lineNumber: 60,
                                columnNumber: 13
                            }, this))
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                        lineNumber: 58,
                        columnNumber: 9
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                        ref: choose,
                        type: "button",
                        id: id + "-choose",
                        className: "btn btn-outline btn-sm",
                        disabled: disabled,
                        "aria-label": (maxFiles > 1 ? "Choose files for " : "Choose file for ") + plainLabel,
                        "aria-invalid": !!error,
                        "aria-describedby": id + "-help " + id + "-error",
                        onClick: ()=>input.current?.click(),
                        children: files.length ? maxFiles > 1 ? "Add photos" : "Replace file" : maxFiles > 1 ? "Choose files" : "Choose file"
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                        lineNumber: 68,
                        columnNumber: 9
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                lineNumber: 47,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                id: id + "-error",
                className: "field-error",
                role: "alert",
                hidden: !error,
                children: error
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
                lineNumber: 74,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/upload-dropzone.tsx",
        lineNumber: 42,
        columnNumber: 5
    }, this);
}
_s(UploadDropzone, "4tQHjaMqmeogvsSit08+NFvI8tw=", false, function() {
    return [
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"],
        __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$index$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["useId"]
    ];
});
_c = UploadDropzone;
var _c;
__turbopack_context__.k.register(_c, "UploadDropzone");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

/** Pure helpers. No hooks, so server components can import them. */ __turbopack_context__.s([
    "cx",
    ()=>cx,
    "normalizeOptions",
    ()=>normalizeOptions
]);
const cx = (...parts)=>parts.filter(Boolean).join(" ");
const normalizeOptions = (options)=>options.map((option)=>typeof option === "string" ? {
            value: option,
            label: option
        } : {
            ...option,
            value: String(option.value)
        });
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/components/wizard.tsx [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "ChecklistRow",
    ()=>ChecklistRow,
    "ContextCard",
    ()=>ContextCard,
    "DraftStatus",
    ()=>DraftStatus,
    "RepeatRow",
    ()=>RepeatRow,
    "ReviewCard",
    ()=>ReviewCard,
    "StatusPill",
    ()=>StatusPill,
    "StepHeading",
    ()=>StepHeading,
    "WizardActions",
    ()=>WizardActions,
    "WizardProgress",
    ()=>WizardProgress
]);
var __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/node_modules/.pnpm/next@16.4.2_@opentelemetry+api@1.9.1_@types+node@24.10.1_react-dom@19.3.1_react@19.3.1__react@19.3.1/node_modules/next/dist/compiled/react/jsx-dev-runtime.js [app-client] (ecmascript)");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/utils.ts [app-client] (ecmascript)");
;
;
function WizardProgress({ steps, step, completed = -1, label = "Application progress", id = "wizard-progress", onNavigate, readOnly = false }) {
    const count = steps.length;
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "wizard-progress",
        id: id,
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "wizard-meta",
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                        children: label
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 14,
                        columnNumber: 36
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("strong", {
                        children: [
                            "Step ",
                            step + 1,
                            " of ",
                            count
                        ]
                    }, void 0, true, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 14,
                        columnNumber: 56
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 14,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                id: id + "-meter",
                className: "wizard-track",
                role: "progressbar",
                "aria-label": label,
                "aria-valuemin": 1,
                "aria-valuemax": count,
                "aria-valuenow": step + 1,
                "aria-valuetext": `Step ${step + 1} of ${count}: ${steps[step]}`,
                children: /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                    className: "wizard-fill",
                    style: {
                        width: (step + 1) / count * 100 + "%"
                    }
                }, void 0, false, {
                    fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                    lineNumber: 16,
                    columnNumber: 9
                }, this)
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 15,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("nav", {
                className: "wizard-stops",
                "aria-label": "Application steps",
                children: steps.map((name, index)=>{
                    const content = /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Fragment"], {
                        children: [
                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("b", {
                                children: index + 1
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                                lineNumber: 20,
                                columnNumber: 29
                            }, this),
                            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                                className: "step-name",
                                children: name
                            }, void 0, false, {
                                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                                lineNumber: 20,
                                columnNumber: 47
                            }, this)
                        ]
                    }, void 0, true, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 20,
                        columnNumber: 27
                    }, this);
                    const className = (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("wizard-stop", index <= completed && "is-complete");
                    const current = index === step ? "step" : undefined;
                    return readOnly ? /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                        className: className,
                        "aria-current": current,
                        children: content
                    }, name, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 24,
                        columnNumber: 15
                    }, this) : /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                        type: "button",
                        className: className,
                        "aria-current": current,
                        disabled: index > completed + 1,
                        onClick: ()=>onNavigate?.(index),
                        children: content
                    }, name, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 25,
                        columnNumber: 15
                    }, this);
                })
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 18,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
        lineNumber: 13,
        columnNumber: 5
    }, this);
}
_c = WizardProgress;
function StepHeading({ title, description, badge, id, headingRef }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "step-heading",
        "data-step-badge": badge,
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("h2", {
                id: id,
                tabIndex: -1,
                ref: headingRef,
                children: title
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 36,
                columnNumber: 7
            }, this),
            description && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                children: description
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 37,
                columnNumber: 23
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
        lineNumber: 35,
        columnNumber: 5
    }, this);
}
_c1 = StepHeading;
function RepeatRow({ title, onRemove, removeLabel = "Remove", children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "repeat-row",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "repeat-top",
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("strong", {
                        children: title
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 47,
                        columnNumber: 9
                    }, this),
                    onRemove && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                        type: "button",
                        className: "btn btn-text btn-sm",
                        onClick: onRemove,
                        children: removeLabel
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 48,
                        columnNumber: 22
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 46,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "wizard-grid",
                children: children
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 50,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
        lineNumber: 45,
        columnNumber: 5
    }, this);
}
_c2 = RepeatRow;
function ReviewCard({ title, rows, emptyText = "Not supplied", onEdit }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("article", {
        className: "review-card",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "review-title",
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("h3", {
                        children: title
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 60,
                        columnNumber: 9
                    }, this),
                    onEdit && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                        type: "button",
                        className: "btn btn-outline btn-sm",
                        "aria-label": "Edit " + title,
                        onClick: onEdit,
                        children: "Edit"
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 61,
                        columnNumber: 20
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 59,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("dl", {
                children: rows.flatMap(([key, value])=>[
                        /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("dt", {
                            children: key
                        }, key + "-term", false, {
                            fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                            lineNumber: 63,
                            columnNumber: 44
                        }, this),
                        /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("dd", {
                            children: value || emptyText
                        }, key + "-value", false, {
                            fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                            lineNumber: 63,
                            columnNumber: 80
                        }, this)
                    ])
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 63,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
        lineNumber: 58,
        columnNumber: 5
    }, this);
}
_c3 = ReviewCard;
function ContextCard({ title, children, action, welcome = false }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: (0, __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$utils$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__["cx"])("context-card", welcome && "welcome-card"),
        children: [
            welcome ? /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "welcome-card-copy",
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("strong", {
                        children: title
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 72,
                        columnNumber: 53
                    }, this),
                    children
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 72,
                columnNumber: 18
            }, this) : /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(__TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["Fragment"], {
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("strong", {
                        children: title
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 72,
                        columnNumber: 98
                    }, this),
                    children
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 72,
                columnNumber: 96
            }, this),
            action
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
        lineNumber: 71,
        columnNumber: 5
    }, this);
}
_c4 = ContextCard;
function StatusPill({ children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
        className: "status-pill",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
        lineNumber: 79,
        columnNumber: 76
    }, this);
}
_c5 = StatusPill;
function ChecklistRow({ number, title, description, status, action }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "checklist-row",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("span", {
                className: "checklist-number",
                children: String(number).padStart(2, "0")
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 85,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "checklist-body",
                children: [
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("h3", {
                        children: title
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 86,
                        columnNumber: 39
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
                        children: description
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 86,
                        columnNumber: 55
                    }, this),
                    action
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 86,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])(StatusPill, {
                children: status
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 87,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
        lineNumber: 84,
        columnNumber: 5
    }, this);
}
_c6 = ChecklistRow;
function WizardActions({ onBack, showBack = false, onSaveDraft, nextLabel = "Continue", backLabel = "Back", nextProps }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
        className: "wizard-actions",
        children: [
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                type: "button",
                className: "btn btn-outline",
                hidden: !showBack,
                onClick: onBack,
                children: backLabel
            }, void 0, false, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 99,
                columnNumber: 7
            }, this),
            /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("div", {
                className: "wizard-actions-right",
                children: [
                    onSaveDraft && /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                        type: "button",
                        className: "btn btn-text btn-sm",
                        onClick: onSaveDraft,
                        children: "Save draft"
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 101,
                        columnNumber: 25
                    }, this),
                    /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("button", {
                        type: "submit",
                        className: "btn",
                        ...nextProps,
                        children: nextLabel
                    }, void 0, false, {
                        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                        lineNumber: 102,
                        columnNumber: 9
                    }, this)
                ]
            }, void 0, true, {
                fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
                lineNumber: 100,
                columnNumber: 7
            }, this)
        ]
    }, void 0, true, {
        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
        lineNumber: 98,
        columnNumber: 5
    }, this);
}
_c7 = WizardActions;
function DraftStatus({ children }) {
    return /*#__PURE__*/ (0, __TURBOPACK__imported__module__$5b$project$5d2f$node_modules$2f2e$pnpm$2f$next$40$16$2e$4$2e$2_$40$opentelemetry$2b$api$40$1$2e$9$2e$1_$40$types$2b$node$40$24$2e$10$2e$1_react$2d$dom$40$19$2e$3$2e$1_react$40$19$2e$3$2e$1_$5f$react$40$19$2e$3$2e$1$2f$node_modules$2f$next$2f$dist$2f$compiled$2f$react$2f$jsx$2d$dev$2d$runtime$2e$js__$5b$app$2d$client$5d$__$28$ecmascript$29$__["jsxDEV"])("p", {
        className: "draft-status",
        role: "status",
        children: children
    }, void 0, false, {
        fileName: "[project]/apps/shared/design-system/src/components/wizard.tsx",
        lineNumber: 109,
        columnNumber: 78
    }, this);
}
_c8 = DraftStatus;
var _c, _c1, _c2, _c3, _c4, _c5, _c6, _c7, _c8;
__turbopack_context__.k.register(_c, "WizardProgress");
__turbopack_context__.k.register(_c1, "StepHeading");
__turbopack_context__.k.register(_c2, "RepeatRow");
__turbopack_context__.k.register(_c3, "ReviewCard");
__turbopack_context__.k.register(_c4, "ContextCard");
__turbopack_context__.k.register(_c5, "StatusPill");
__turbopack_context__.k.register(_c6, "ChecklistRow");
__turbopack_context__.k.register(_c7, "WizardActions");
__turbopack_context__.k.register(_c8, "DraftStatus");
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/data/channel-icons.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

// Zoho: https://www.zohowebstatic.com/sites/zweb/images/zoho-logo.svg
// Shopify full-color bag: https://www.shopify.com/brand-assets
// Airwallex logo: https://www.airwallex.com/
// Other brand marks: Simple Icons (CC0), https://github.com/simple-icons/simple-icons
// Bank and ArrowSquareOut: Phosphor Icons (MIT), https://github.com/phosphor-icons/core
/** Payment-channel and action icons, copied unchanged from the onboarding page. */ __turbopack_context__.s([
    "channelIcons",
    ()=>channelIcons
]);
const channelIcons = {
    "zoho": "<svg aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" viewBox=\"0 0 830.9 286.6\"><defs><path id=\"A\" d=\"M0 0h830.9v286.6H0z\"/></defs><clipPath id=\"B\"><use xlink:href=\"#A\"/></clipPath><g clip-path=\"url(#B)\"><path d=\"M830.9 61.2v197.1l-26.8 26.8v-193l26.8-30.9z\" fill=\"#dc7e28\"/><linearGradient id=\"C\" gradientUnits=\"userSpaceOnUse\" x1=\"622.059\" y1=\"87.308\" x2=\"800.809\" y2=\"284.238\"><stop offset=\".006\" stop-color=\"#f8c51b\"/><stop offset=\"1\" stop-color=\"#e78f24\"/></linearGradient><path d=\"M804.1,92.1H623.9v193h180.2V92.1z\" fill=\"url(#C)\"/><path d=\"M652.2 61.3l-28.3 30.8h180.2l26.8-30.9-178.7.1z\" fill=\"#fdd600\"/><path d=\"M429 69.8l177.2-24.7-14.8 42.5-174.8 23.9L429 69.8z\" fill=\"#90c7ea\"/><linearGradient id=\"D\" gradientUnits=\"userSpaceOnUse\" x1=\"422.841\" y1=\"111.299\" x2=\"607.191\" y2=\"259.339\"><stop offset=\".006\" stop-color=\"#1e8aca\"/><stop offset=\"1\" stop-color=\"#01659e\"/></linearGradient><path d=\"M591.4 87.6L616 260.5l-174.8 24.6-24.6-173.6 174.8-23.9z\" fill=\"url(#D)\"/><path d=\"M591.4 87.6L616 260.5l13.4-37.3-23.2-178.1\" fill=\"#0b98d5\"/><linearGradient id=\"E\" gradientUnits=\"userSpaceOnUse\" x1=\"322.3\" y1=\"119.33\" x2=\"322.3\" y2=\"280.87\"><stop offset=\"0\" stop-color=\"#269f49\"/><stop offset=\"1\" stop-color=\"#008a54\"/></linearGradient><path d=\"M279.3 55l156.9 70.8-70.8 160.8-157-70.8L279.3 55z\" fill=\"url(#E)\"/><path d=\"M263,0l16.3,55l156.9,70.8L423,73.3L263,0z\" fill=\"#95cea0\"/><path d=\"M263,0l-63.2,149.9l8.6,65.9L279.3,55L263,0z\" fill=\"#69bf6d\"/><linearGradient id=\"F\" gradientUnits=\"userSpaceOnUse\" x1=\"87.981\" y1=\"103.528\" x2=\"115.761\" y2=\"271.238\"><stop offset=\"0\" stop-color=\"#d81f32\"/><stop offset=\"1\" stop-color=\"#bb2637\"/></linearGradient><path d=\"M175.4 87.4l25.9 170.1-173.4 27.2L0 114.2l175.4-26.8z\" fill=\"url(#F)\"/><path d=\"M187.3 25.4L213 197.2l-11.7 60.3-25.9-170.1 11.9-62z\" fill=\"#761216\"/><path d=\"M776.6 161.5c-3.6-9-8.8-17-15.8-24.1-6.7-6.8-14.2-12-22.5-15.4-8.3-3.5-17.3-5.2-26.9-5.2-9.7 0-18.8 1.7-27.1 5.2-8.4 3.5-15.9 8.6-22.5 15.4-7 7-12.2 15-15.7 24s-5.2 18.7-5.2 29.3c0 10.4 1.8 20.2 5.3 29.2s8.8 17.1 15.7 24.3c6.5 6.7 13.9 11.8 22.2 15.2s17.5 5.1 27.4 5.1c9.6 0 18.5-1.7 26.9-5.1 8.3-3.4 15.9-8.5 22.5-15.2 7-7.2 12.3-15.2 15.8-24.2 3.6-9 5.4-18.8 5.4-29.3-.1-10.5-1.9-20.2-5.5-29.2zm-37 63.6c-6.9 8.3-16.2 12.5-28.2 12.5-12.1 0-21.4-4.1-28.4-12.4-6.9-8.3-10.4-19.7-10.4-34.4 0-14.9 3.5-26.5 10.4-34.9s16.3-12.5 28.4-12.5c12 0 21.3 4.2 28.2 12.5 6.9 8.4 10.4 20 10.4 34.9 0 14.6-3.5 26-10.4 34.3zm-582.8 5.3c-1.4-1.6-3.2-2.8-5.4-3.6-2.3-.8-5.1-1.2-8.4-1.2-3.1 0-6.6.3-10.6 1l-45.8 7.8c.5-3.5 2.2-8.2 5.3-13.8 3.4-6.3 8.5-13.9 15.3-22.8l5.3-7.1c.9-1.1 2.1-2.7 3.7-4.8 10.5-13.7 17-24.9 19.4-33.7 1.4-5 2.3-10 2.6-15 .1-1.4.1-2.8.1-4.1 0-3.6-.3-7.2-.9-10.7-.5-3.2-1.3-5.9-2.4-8s-2.4-3.7-4-4.8c-1.9-1.1-4.5-1.6-7.9-1.6-2.8 0-6.2.3-10.2 1L60 118.1c-6.4 1.1-11.1 3-14.2 5.8-2.4 2.3-3.6 5.2-3.6 8.5 0 .9.1 1.8.2 2.7.7 4.5 3.1 7.8 6.9 9.5 2.2 1 4.9 1.5 8.1 1.5 2.1 0 4.5-.2 7.1-.7l44.3-7.5c.1.8.1 1.6.1 2.3 0 2.8-.5 5.5-1.4 8.1-1.3 3.7-4.6 8.9-9.8 15.6-1.5 1.8-3.8 4.7-6.8 8.5C78.7 187 70.2 199.3 65 209.6c-3.7 7.1-6.2 14-7.6 20.9-.8 4-1.2 7.8-1.2 11.5a48.98 48.98 0 0 0 .6 7.7c.6 3.5 1.5 6.5 2.7 8.8s2.7 4 4.5 5c1.7.9 4.3 1.3 7.8 1.3 4.4 0 10.4-.7 17.9-1.9l48-8.2c8.5-1.5 14.4-3.5 17.8-6.3 2.7-2.3 4.2-5.4 4.2-9a15.04 15.04 0 0 0-.3-2.9c-.4-2.4-1.2-4.5-2.6-6.1zm217.7-115c-6.2-6.5-13.7-11.6-22.4-15.3s-17.5-5.6-26.4-5.6h-.4c-9 .1-17.9 2.1-26.7 6-9.2 4-17.2 9.6-24 16.8s-12.3 15.8-16.6 25.9c-4.2 10-6.6 19.9-7 29.9-.1 1.1-.1 2.3-.1 3.4 0 8.8 1.5 17.4 4.5 25.8 3.2 8.9 7.9 16.6 14.1 23.1s13.9 11.6 22.9 15.5c8.6 3.7 17.4 5.5 26.3 5.5h.2c9 0 17.9-2 26.7-5.7 9.3-4.1 17.3-9.8 24.2-17s12.4-15.8 16.7-25.8c4.2-10 6.6-20 6.9-29.9 0-1 .1-1.9.1-2.9 0-8.9-1.6-17.7-4.7-26.2-3.4-9.2-8.2-17-14.3-23.5zm-17.2 70.1c-5.9 13.9-13.7 23.5-23.4 28.8-5.2 2.8-10.5 4.2-16 4.2-4.8 0-9.7-1.1-14.8-3.2-11-4.7-17.8-12.2-20.8-22.8-1-3.6-1.5-7.3-1.5-11.2 0-7.8 2-16.3 5.9-25.6 6-14.3 13.9-24 23.6-29.3 5.2-2.8 10.5-4.3 16-4.3 4.8 0 9.8 1.1 15 3.3 10.9 4.6 17.7 12.2 20.6 22.8.9 3.5 1.4 7.2 1.4 11 .1 7.9-1.9 16.7-6 26.3zm204.4-64.8c-.8-5.4-2.6-9.5-5.6-12.1-2.4-2.1-5.3-3.2-8.7-3.2-.9 0-1.8.1-2.7.2-4.5.7-8 2.8-10.1 6.2-1.5 2.5-2.3 5.5-2.3 9 0 1.3.1 2.7.3 4.2l6.4 45-50.3 7.4-6.4-45c-.8-5.2-2.6-9.3-5.5-12-2.4-2.2-5.3-3.4-8.6-3.4-.8 0-1.6.1-2.4.2-4.7.7-8.3 2.7-10.5 6.2-1.6 2.5-2.4 5.5-2.4 9 0 1.4.1 2.8.3 4.3l17.2 117c.8 5.4 2.7 9.5 5.8 12.1 2.4 2.1 5.4 3.1 8.9 3.1.9 0 1.9-.1 2.9-.2 4.3-.6 7.7-2.7 9.7-6.2 1.4-2.5 2.1-5.4 2.1-8.8 0-1.4-.1-2.8-.3-4.3l-7-46.2 50.3-7.4 7 46.2c.8 5.3 2.6 9.4 5.7 12 2.4 2.1 5.4 3.2 8.8 3.2.9 0 1.8-.1 2.7-.2 4.5-.7 8-2.7 10-6.2 1.5-2.5 2.2-5.4 2.2-8.9 0-1.4-.1-2.8-.3-4.3l-17.2-116.9z\" fill=\"#fff\"/><path d=\"M0 114.2l3.4-17.1 8.8-43.6 175.1-28.1-11.9 62L0 114.2z\" fill=\"#ec473f\"/></g></svg>",
    "shopify": "<svg aria-hidden=\"true\" focusable=\"false\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 89 101\"><path fill=\"#95BF47\" d=\"M77.667 19.756c-.07-.505-.51-.785-.877-.816-.363-.03-7.482-.139-7.482-.139s-5.954-5.781-6.542-6.37c-.588-.588-1.736-.41-2.183-.277-.006.003-1.118.347-2.99.927a20.969 20.969 0 00-1.433-3.518c-2.12-4.045-5.224-6.184-8.974-6.19h-.014c-.261 0-.52.025-.78.047a11.451 11.451 0 00-.338-.39c-1.635-1.749-3.73-2.6-6.24-2.525-4.844.138-9.668 3.637-13.58 9.851-2.752 4.373-4.847 9.866-5.44 14.119l-9.539 2.954c-2.808.883-2.896.969-3.263 3.616-.271 2-7.618 58.807-7.618 58.807L61.94 100.5l26.683-6.633S77.737 20.26 77.667 19.756zM54.51 14.035l-4.778 1.479c-.036-2.453-.327-5.865-1.47-8.814 3.676.696 5.485 4.855 6.248 7.335zm-7.999 2.477l-10.279 3.183c.994-3.804 2.877-7.591 5.191-10.074.86-.924 2.064-1.953 3.49-2.541 1.34 2.796 1.632 6.755 1.598 9.432zm-6.6-12.784c1.138-.025 2.095.225 2.913.763-1.31.68-2.574 1.657-3.762 2.93-3.076 3.301-5.435 8.426-6.375 13.37-2.933.907-5.801 1.797-8.442 2.613 1.667-7.782 8.19-19.46 15.666-19.676z\"/><path fill=\"#5E8E3E\" d=\"M76.793 18.943c-.363-.03-7.482-.139-7.482-.139s-5.954-5.782-6.542-6.37c-.22-.219-.516-.333-.827-.38l.003 88.443 26.68-6.63S77.74 20.263 77.67 19.758c-.07-.504-.513-.785-.877-.815z\"/><path fill=\"#fff\" d=\"M47.152 32.662l-3.099 11.594s-3.456-1.573-7.554-1.315c-6.01.38-6.073 4.17-6.012 5.121.327 5.186 13.969 6.318 14.734 18.463.602 9.555-5.068 16.092-13.239 16.608-9.807.618-15.206-5.166-15.206-5.166l2.078-8.84s5.435 4.101 9.785 3.827c2.841-.18 3.856-2.492 3.754-4.126-.428-6.764-11.536-6.364-12.238-17.478-.59-9.352 5.552-18.83 19.104-19.684 5.221-.336 7.893.996 7.893.996z\"/></svg>",
    "wise": "<svg aria-hidden=\"true\" focusable=\"false\" fill=\"#9FE870\" role=\"img\" viewBox=\"0 0 24 24\" xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M6.488 7.469 0 15.05h11.585l1.301-3.576H7.922l3.033-3.507.01-.092L8.993 4.48h8.873l-6.878 18.925h4.706L24 .595H2.543l3.945 6.874Z\"/></svg>",
    "revolut": "<svg aria-hidden=\"true\" focusable=\"false\" fill=\"#191C1F\" role=\"img\" viewBox=\"0 0 24 24\" xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M20.9133 6.9566C20.9133 3.1208 17.7898 0 13.9503 0H2.424v3.8605h10.9782c1.7376 0 3.177 1.3651 3.2087 3.043.016.84-.2994 1.633-.8878 2.2324-.5886.5998-1.375.9303-2.2144.9303H9.2322a.2756.2756 0 0 0-.2755.2752v3.431c0 .0585.018.1142.052.1612L16.2646 24h5.3114l-7.2727-10.094c3.6625-.1838 6.61-3.2612 6.61-6.9494zM6.8943 5.9229H2.424V24h4.4704z\"/></svg>",
    "arrow-square-out": "<svg aria-hidden=\"true\" focusable=\"false\" fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 256 256\" fill=\"currentColor\"><path d=\"M224,104a8,8,0,0,1-16,0V59.32l-66.33,66.34a8,8,0,0,1-11.32-11.32L196.68,48H152a8,8,0,0,1,0-16h64a8,8,0,0,1,8,8Zm-40,24a8,8,0,0,0-8,8v72H48V80h72a8,8,0,0,0,0-16H48A16,16,0,0,0,32,80V208a16,16,0,0,0,16,16H176a16,16,0,0,0,16-16V136A8,8,0,0,0,184,128Z\"/></svg>",
    "bank": "<svg aria-hidden=\"true\" focusable=\"false\" fill=\"#75B7FF\" xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 256 256\" fill=\"#75B7FF\"><path d=\"M24,104H48v64H32a8,8,0,0,0,0,16H224a8,8,0,0,0,0-16H208V104h24a8,8,0,0,0,4.19-14.81l-104-64a8,8,0,0,0-8.38,0l-104,64A8,8,0,0,0,24,104Zm40,0H96v64H64Zm80,0v64H112V104Zm48,64H160V104h32ZM128,41.39,203.74,88H52.26ZM248,208a8,8,0,0,1-8,8H16a8,8,0,0,1,0-16H240A8,8,0,0,1,248,208Z\"/></svg>",
    "airwallex": "<svg aria-hidden=\"true\" focusable=\"false\" viewBox=\"0 0 36 24\"><defs><path d=\"M150.743 11.045c2.213 0 3.066 1.354 3.185 2.533a.128.128 0 0 1-.128.14h-6.077a.128.128 0 0 1-.127-.144c.164-1.152 1.185-2.529 3.147-2.529zm3.331 7.496a.254.254 0 0 0-.207.105c-.548.772-1.44 1.248-2.772 1.248-1.835 0-3.428-1.206-3.6-2.915a.128.128 0 0 1 .127-.14h10.919c.031-.096.095-.828.095-1.497 0-5.092-3.036-8.116-7.957-8.116-4.122 0-7.925 3.246-7.925 8.339 0 5.316 3.899 8.435 8.277 8.435 3.957 0 6.464-2.214 7.277-4.89.005-.016.032-.116.062-.262a.255.255 0 0 0-.25-.307h-4.046zm9.655-3.057l-5.177-7.38a.255.255 0 0 1 .21-.401h5.09c.087 0 .167.043.215.115l2.66 4.05c.05.077.164.076.214-.002l2.599-4.045a.255.255 0 0 1 .215-.118h4.798c.208 0 .329.233.21.402l-5.108 7.186a.254.254 0 0 0-.001.293c1.672 2.38 3.583 5.13 5.298 7.537.12.169 0 .401-.208.401h-5.055a.256.256 0 0 1-.214-.114l-2.758-4.182a.128.128 0 0 0-.213 0c-.826 1.228-1.906 2.938-2.725 4.182a.255.255 0 0 1-.214.114h-4.712a.254.254 0 0 1-.21-.399l5.087-7.349a.254.254 0 0 0 0-.29zm-27.43 7.784V.733c0-.141.115-.255.256-.255h4.346c.141 0 .256.114.256.255v22.535c0 .14-.115.254-.256.254h-4.346a.255.255 0 0 1-.256-.254zm-7.158 0V.733c0-.141.115-.255.256-.255h4.346c.141 0 .255.114.255.255v22.535c0 .14-.114.254-.255.254h-4.346a.255.255 0 0 1-.256-.254zm-10.748-3.47c1.95 0 3.611-1.527 3.611-4.201 0-2.737-1.63-4.17-3.611-4.17-2.077 0-3.643 1.433-3.643 4.17 0 2.61 1.63 4.202 3.643 4.202zm3.643 1.687c-.703 1.528-2.3 2.483-4.282 2.483-4.666 0-7.893-3.533-7.893-8.403 0-4.71 3.036-8.34 7.733-8.34 2.844 0 4.09 1.56 4.41 2.292v-1.56c0-.14.114-.254.256-.254h4.186c.14 0 .255.114.255.255v15.31c0 .14-.114.254-.255.254h-4.183a.255.255 0 0 1-.255-.258c.008-.575.028-1.904.028-1.779zM99.496 7.878l2.911 8.818c.04.12.21.116.244-.005l2.487-8.802a.255.255 0 0 1 .246-.186h4.22c.173 0 .296.166.245.33l-4.763 15.31a.255.255 0 0 1-.244.18h-4.453a.256.256 0 0 1-.242-.174l-3.27-9.682c-.04-.116-.205-.115-.243 0l-3.21 9.68a.255.255 0 0 1-.242.175h-4.549a.256.256 0 0 1-.244-.178l-4.825-15.31a.255.255 0 0 1 .244-.331h4.508c.114 0 .215.076.246.186l2.487 8.774c.034.12.204.124.244.005l2.942-8.79a.256.256 0 0 1 .243-.175h4.775c.11 0 .209.07.243.175zm-17.25 4.287a.255.255 0 0 1-.299.251 7.027 7.027 0 0 0-1.235-.098c-1.95 0-3.707 1.146-3.707 4.297v6.653c0 .14-.114.254-.255.254h-4.346a.255.255 0 0 1-.256-.254V7.958c0-.14.114-.255.256-.255h4.186c.141 0 .255.114.255.255v1.878c.831-1.783 2.845-2.292 4.123-2.292.388 0 .776.042 1.079.108.117.026.199.13.199.249v4.264zM64.894 23.268V7.958c0-.14.115-.255.256-.255h4.346c.141 0 .256.114.256.255v15.31c0 .14-.115.254-.256.254H65.15a.255.255 0 0 1-.256-.254zM67.291.032c1.598 0 2.876 1.273 2.876 2.833 0 1.56-1.278 2.833-2.876 2.833-1.534 0-2.812-1.273-2.812-2.833 0-1.56 1.278-2.833 2.812-2.833zM49.417 14.355h5.136c.088 0 .15-.086.12-.169L52.137 6.9a.128.128 0 0 0-.242-.001l-2.597 7.287c-.03.082.032.17.12.17zm6.733 4.584h-8.395a.255.255 0 0 0-.24.17l-1.51 4.244a.255.255 0 0 1-.241.17H41.01a.255.255 0 0 1-.24-.345L49.11 1.12a.255.255 0 0 1 .239-.165h5.494c.106 0 .202.066.239.166l8.246 22.058a.255.255 0 0 1-.24.343h-4.947a.256.256 0 0 1-.241-.17l-1.51-4.243a.256.256 0 0 0-.24-.17z\" id=\"75b5dc0b-bc59-4f95-bb05-6d76a78d2fde\"></path><linearGradient x1=\"0%\" y1=\"0%\" x2=\"100%\" y2=\"100%\" id=\"d5d64895-8758-4c8d-b54b-e791a88fef71\"><stop stop-color=\"#FF4244\" offset=\"0%\"></stop><stop stop-color=\"#FF8E3C\" offset=\"100%\"></stop></linearGradient></defs><g fill=\"none\" fill-rule=\"evenodd\"><g><use fill=\"#000\" xlink:href=\"#75b5dc0b-bc59-4f95-bb05-6d76a78d2fde\"></use><path d=\"M34.614 9.421a4.452 4.452 0 0 1 1.057 4.77l-2.347 6.376c-.616 1.674-2.02 2.969-3.755 3.307a4.882 4.882 0 0 1-4.732-1.69L10.763 5.322a.31.31 0 0 0-.528.093L5.656 17.8c-.095.256.157.504.407.402l5.619-2.295a2.481 2.481 0 0 1 3.296 1.546c.415 1.273-.283 2.648-1.512 3.15L6.126 23.6c-1.359.555-2.92.457-4.144-.36a4.461 4.461 0 0 1-1.704-5.26l5.41-14.628C6.329 1.618 7.789.394 9.594.078a5.025 5.025 0 0 1 4.768 1.755l8.078 9.68 7.43-3.035c1.651-.674 3.469-.313 4.744.943zm-4.285 4.862c.094-.256-.158-.504-.408-.401l-4.105 1.676 2.462 2.951a.31.31 0 0 0 .53-.093l1.52-4.133z\" fill=\"url(#d5d64895-8758-4c8d-b54b-e791a88fef71)\"></path></g></g></svg>"
};
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/data/phone-countries.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([
    "phoneCountries",
    ()=>phoneCountries
]);
const phoneCountries = [
    {
        "iso": "af",
        "name": "Afghanistan",
        "code": "+93"
    },
    {
        "iso": "ax",
        "name": "Åland Islands",
        "code": "+358"
    },
    {
        "iso": "al",
        "name": "Albania",
        "code": "+355"
    },
    {
        "iso": "dz",
        "name": "Algeria",
        "code": "+213"
    },
    {
        "iso": "as",
        "name": "American Samoa",
        "code": "+1"
    },
    {
        "iso": "ad",
        "name": "Andorra",
        "code": "+376"
    },
    {
        "iso": "ao",
        "name": "Angola",
        "code": "+244"
    },
    {
        "iso": "ai",
        "name": "Anguilla",
        "code": "+1"
    },
    {
        "iso": "ag",
        "name": "Antigua and Barbuda",
        "code": "+1"
    },
    {
        "iso": "ar",
        "name": "Argentina",
        "code": "+54"
    },
    {
        "iso": "am",
        "name": "Armenia",
        "code": "+374"
    },
    {
        "iso": "aw",
        "name": "Aruba",
        "code": "+297"
    },
    {
        "iso": "ac",
        "name": "Ascension Island",
        "code": "+247"
    },
    {
        "iso": "au",
        "name": "Australia",
        "code": "+61"
    },
    {
        "iso": "at",
        "name": "Austria",
        "code": "+43"
    },
    {
        "iso": "az",
        "name": "Azerbaijan",
        "code": "+994"
    },
    {
        "iso": "bs",
        "name": "Bahamas",
        "code": "+1"
    },
    {
        "iso": "bh",
        "name": "Bahrain",
        "code": "+973"
    },
    {
        "iso": "bd",
        "name": "Bangladesh",
        "code": "+880"
    },
    {
        "iso": "bb",
        "name": "Barbados",
        "code": "+1"
    },
    {
        "iso": "by",
        "name": "Belarus",
        "code": "+375"
    },
    {
        "iso": "be",
        "name": "Belgium",
        "code": "+32"
    },
    {
        "iso": "bz",
        "name": "Belize",
        "code": "+501"
    },
    {
        "iso": "bj",
        "name": "Benin",
        "code": "+229"
    },
    {
        "iso": "bm",
        "name": "Bermuda",
        "code": "+1"
    },
    {
        "iso": "bt",
        "name": "Bhutan",
        "code": "+975"
    },
    {
        "iso": "bo",
        "name": "Bolivia",
        "code": "+591"
    },
    {
        "iso": "ba",
        "name": "Bosnia and Herzegovina",
        "code": "+387"
    },
    {
        "iso": "bw",
        "name": "Botswana",
        "code": "+267"
    },
    {
        "iso": "br",
        "name": "Brazil",
        "code": "+55"
    },
    {
        "iso": "io",
        "name": "British Indian Ocean Territory",
        "code": "+246"
    },
    {
        "iso": "vg",
        "name": "British Virgin Islands",
        "code": "+1"
    },
    {
        "iso": "bn",
        "name": "Brunei",
        "code": "+673"
    },
    {
        "iso": "bg",
        "name": "Bulgaria",
        "code": "+359"
    },
    {
        "iso": "bf",
        "name": "Burkina Faso",
        "code": "+226"
    },
    {
        "iso": "bi",
        "name": "Burundi",
        "code": "+257"
    },
    {
        "iso": "kh",
        "name": "Cambodia",
        "code": "+855"
    },
    {
        "iso": "cm",
        "name": "Cameroon",
        "code": "+237"
    },
    {
        "iso": "ca",
        "name": "Canada",
        "code": "+1"
    },
    {
        "iso": "cv",
        "name": "Cape Verde",
        "code": "+238"
    },
    {
        "iso": "bq",
        "name": "Caribbean Netherlands",
        "code": "+599"
    },
    {
        "iso": "ky",
        "name": "Cayman Islands",
        "code": "+1"
    },
    {
        "iso": "cf",
        "name": "Central African Republic",
        "code": "+236"
    },
    {
        "iso": "td",
        "name": "Chad",
        "code": "+235"
    },
    {
        "iso": "cl",
        "name": "Chile",
        "code": "+56"
    },
    {
        "iso": "cn",
        "name": "China",
        "code": "+86"
    },
    {
        "iso": "cx",
        "name": "Christmas Island",
        "code": "+61"
    },
    {
        "iso": "cc",
        "name": "Cocos (Keeling) Islands",
        "code": "+61"
    },
    {
        "iso": "co",
        "name": "Colombia",
        "code": "+57"
    },
    {
        "iso": "km",
        "name": "Comoros",
        "code": "+269"
    },
    {
        "iso": "cg",
        "name": "Congo (Brazzaville)",
        "code": "+242"
    },
    {
        "iso": "cd",
        "name": "Congo (Kinshasa)",
        "code": "+243"
    },
    {
        "iso": "ck",
        "name": "Cook Islands",
        "code": "+682"
    },
    {
        "iso": "cr",
        "name": "Costa Rica",
        "code": "+506"
    },
    {
        "iso": "ci",
        "name": "Côte d'Ivoire",
        "code": "+225"
    },
    {
        "iso": "hr",
        "name": "Croatia",
        "code": "+385"
    },
    {
        "iso": "cu",
        "name": "Cuba",
        "code": "+53"
    },
    {
        "iso": "cw",
        "name": "Curaçao",
        "code": "+599"
    },
    {
        "iso": "cy",
        "name": "Cyprus",
        "code": "+357"
    },
    {
        "iso": "cz",
        "name": "Czech Republic",
        "code": "+420"
    },
    {
        "iso": "dk",
        "name": "Denmark",
        "code": "+45"
    },
    {
        "iso": "dj",
        "name": "Djibouti",
        "code": "+253"
    },
    {
        "iso": "dm",
        "name": "Dominica",
        "code": "+1"
    },
    {
        "iso": "do",
        "name": "Dominican Republic",
        "code": "+1"
    },
    {
        "iso": "ec",
        "name": "Ecuador",
        "code": "+593"
    },
    {
        "iso": "eg",
        "name": "Egypt",
        "code": "+20"
    },
    {
        "iso": "sv",
        "name": "El Salvador",
        "code": "+503"
    },
    {
        "iso": "gq",
        "name": "Equatorial Guinea",
        "code": "+240"
    },
    {
        "iso": "er",
        "name": "Eritrea",
        "code": "+291"
    },
    {
        "iso": "ee",
        "name": "Estonia",
        "code": "+372"
    },
    {
        "iso": "sz",
        "name": "Eswatini",
        "code": "+268"
    },
    {
        "iso": "et",
        "name": "Ethiopia",
        "code": "+251"
    },
    {
        "iso": "fk",
        "name": "Falkland Islands (Malvinas)",
        "code": "+500"
    },
    {
        "iso": "fo",
        "name": "Faroe Islands",
        "code": "+298"
    },
    {
        "iso": "fj",
        "name": "Fiji",
        "code": "+679"
    },
    {
        "iso": "fi",
        "name": "Finland",
        "code": "+358"
    },
    {
        "iso": "fr",
        "name": "France",
        "code": "+33"
    },
    {
        "iso": "gf",
        "name": "French Guiana",
        "code": "+594"
    },
    {
        "iso": "pf",
        "name": "French Polynesia",
        "code": "+689"
    },
    {
        "iso": "ga",
        "name": "Gabon",
        "code": "+241"
    },
    {
        "iso": "gm",
        "name": "Gambia",
        "code": "+220"
    },
    {
        "iso": "ge",
        "name": "Georgia",
        "code": "+995"
    },
    {
        "iso": "de",
        "name": "Germany",
        "code": "+49"
    },
    {
        "iso": "gh",
        "name": "Ghana",
        "code": "+233"
    },
    {
        "iso": "gi",
        "name": "Gibraltar",
        "code": "+350"
    },
    {
        "iso": "gr",
        "name": "Greece",
        "code": "+30"
    },
    {
        "iso": "gl",
        "name": "Greenland",
        "code": "+299"
    },
    {
        "iso": "gd",
        "name": "Grenada",
        "code": "+1"
    },
    {
        "iso": "gp",
        "name": "Guadeloupe",
        "code": "+590"
    },
    {
        "iso": "gu",
        "name": "Guam",
        "code": "+1"
    },
    {
        "iso": "gt",
        "name": "Guatemala",
        "code": "+502"
    },
    {
        "iso": "gg",
        "name": "Guernsey",
        "code": "+44"
    },
    {
        "iso": "gn",
        "name": "Guinea",
        "code": "+224"
    },
    {
        "iso": "gw",
        "name": "Guinea-Bissau",
        "code": "+245"
    },
    {
        "iso": "gy",
        "name": "Guyana",
        "code": "+592"
    },
    {
        "iso": "ht",
        "name": "Haiti",
        "code": "+509"
    },
    {
        "iso": "hn",
        "name": "Honduras",
        "code": "+504"
    },
    {
        "iso": "hk",
        "name": "Hong Kong SAR China",
        "code": "+852"
    },
    {
        "iso": "hu",
        "name": "Hungary",
        "code": "+36"
    },
    {
        "iso": "is",
        "name": "Iceland",
        "code": "+354"
    },
    {
        "iso": "in",
        "name": "India",
        "code": "+91"
    },
    {
        "iso": "id",
        "name": "Indonesia",
        "code": "+62"
    },
    {
        "iso": "ir",
        "name": "Iran",
        "code": "+98"
    },
    {
        "iso": "iq",
        "name": "Iraq",
        "code": "+964"
    },
    {
        "iso": "ie",
        "name": "Ireland",
        "code": "+353"
    },
    {
        "iso": "im",
        "name": "Isle of Man",
        "code": "+44"
    },
    {
        "iso": "il",
        "name": "Israel",
        "code": "+972"
    },
    {
        "iso": "it",
        "name": "Italy",
        "code": "+39"
    },
    {
        "iso": "jm",
        "name": "Jamaica",
        "code": "+1"
    },
    {
        "iso": "jp",
        "name": "Japan",
        "code": "+81"
    },
    {
        "iso": "je",
        "name": "Jersey",
        "code": "+44"
    },
    {
        "iso": "jo",
        "name": "Jordan",
        "code": "+962"
    },
    {
        "iso": "kz",
        "name": "Kazakhstan",
        "code": "+7"
    },
    {
        "iso": "ke",
        "name": "Kenya",
        "code": "+254"
    },
    {
        "iso": "ki",
        "name": "Kiribati",
        "code": "+686"
    },
    {
        "iso": "xk",
        "name": "Kosovo",
        "code": "+383"
    },
    {
        "iso": "kw",
        "name": "Kuwait",
        "code": "+965"
    },
    {
        "iso": "kg",
        "name": "Kyrgyzstan",
        "code": "+996"
    },
    {
        "iso": "la",
        "name": "Laos",
        "code": "+856"
    },
    {
        "iso": "lv",
        "name": "Latvia",
        "code": "+371"
    },
    {
        "iso": "lb",
        "name": "Lebanon",
        "code": "+961"
    },
    {
        "iso": "ls",
        "name": "Lesotho",
        "code": "+266"
    },
    {
        "iso": "lr",
        "name": "Liberia",
        "code": "+231"
    },
    {
        "iso": "ly",
        "name": "Libya",
        "code": "+218"
    },
    {
        "iso": "li",
        "name": "Liechtenstein",
        "code": "+423"
    },
    {
        "iso": "lt",
        "name": "Lithuania",
        "code": "+370"
    },
    {
        "iso": "lu",
        "name": "Luxembourg",
        "code": "+352"
    },
    {
        "iso": "mo",
        "name": "Macao SAR China",
        "code": "+853"
    },
    {
        "iso": "mg",
        "name": "Madagascar",
        "code": "+261"
    },
    {
        "iso": "mw",
        "name": "Malawi",
        "code": "+265"
    },
    {
        "iso": "my",
        "name": "Malaysia",
        "code": "+60"
    },
    {
        "iso": "mv",
        "name": "Maldives",
        "code": "+960"
    },
    {
        "iso": "ml",
        "name": "Mali",
        "code": "+223"
    },
    {
        "iso": "mt",
        "name": "Malta",
        "code": "+356"
    },
    {
        "iso": "mh",
        "name": "Marshall Islands",
        "code": "+692"
    },
    {
        "iso": "mq",
        "name": "Martinique",
        "code": "+596"
    },
    {
        "iso": "mr",
        "name": "Mauritania",
        "code": "+222"
    },
    {
        "iso": "mu",
        "name": "Mauritius",
        "code": "+230"
    },
    {
        "iso": "yt",
        "name": "Mayotte",
        "code": "+262"
    },
    {
        "iso": "mx",
        "name": "Mexico",
        "code": "+52"
    },
    {
        "iso": "fm",
        "name": "Micronesia",
        "code": "+691"
    },
    {
        "iso": "md",
        "name": "Moldova",
        "code": "+373"
    },
    {
        "iso": "mc",
        "name": "Monaco",
        "code": "+377"
    },
    {
        "iso": "mn",
        "name": "Mongolia",
        "code": "+976"
    },
    {
        "iso": "me",
        "name": "Montenegro",
        "code": "+382"
    },
    {
        "iso": "ms",
        "name": "Montserrat",
        "code": "+1"
    },
    {
        "iso": "ma",
        "name": "Morocco",
        "code": "+212"
    },
    {
        "iso": "mz",
        "name": "Mozambique",
        "code": "+258"
    },
    {
        "iso": "mm",
        "name": "Myanmar (Burma)",
        "code": "+95"
    },
    {
        "iso": "na",
        "name": "Namibia",
        "code": "+264"
    },
    {
        "iso": "nr",
        "name": "Nauru",
        "code": "+674"
    },
    {
        "iso": "np",
        "name": "Nepal",
        "code": "+977"
    },
    {
        "iso": "nl",
        "name": "Netherlands",
        "code": "+31"
    },
    {
        "iso": "nc",
        "name": "New Caledonia",
        "code": "+687"
    },
    {
        "iso": "nz",
        "name": "New Zealand",
        "code": "+64"
    },
    {
        "iso": "ni",
        "name": "Nicaragua",
        "code": "+505"
    },
    {
        "iso": "ne",
        "name": "Niger",
        "code": "+227"
    },
    {
        "iso": "ng",
        "name": "Nigeria",
        "code": "+234"
    },
    {
        "iso": "nu",
        "name": "Niue",
        "code": "+683"
    },
    {
        "iso": "nf",
        "name": "Norfolk Island",
        "code": "+672"
    },
    {
        "iso": "kp",
        "name": "North Korea",
        "code": "+850"
    },
    {
        "iso": "mk",
        "name": "North Macedonia",
        "code": "+389"
    },
    {
        "iso": "mp",
        "name": "Northern Mariana Islands",
        "code": "+1"
    },
    {
        "iso": "no",
        "name": "Norway",
        "code": "+47"
    },
    {
        "iso": "om",
        "name": "Oman",
        "code": "+968"
    },
    {
        "iso": "pk",
        "name": "Pakistan",
        "code": "+92"
    },
    {
        "iso": "pw",
        "name": "Palau",
        "code": "+680"
    },
    {
        "iso": "ps",
        "name": "Palestinian Territories",
        "code": "+970"
    },
    {
        "iso": "pa",
        "name": "Panama",
        "code": "+507"
    },
    {
        "iso": "pg",
        "name": "Papua New Guinea",
        "code": "+675"
    },
    {
        "iso": "py",
        "name": "Paraguay",
        "code": "+595"
    },
    {
        "iso": "pe",
        "name": "Peru",
        "code": "+51"
    },
    {
        "iso": "ph",
        "name": "Philippines",
        "code": "+63"
    },
    {
        "iso": "pl",
        "name": "Poland",
        "code": "+48"
    },
    {
        "iso": "pt",
        "name": "Portugal",
        "code": "+351"
    },
    {
        "iso": "pr",
        "name": "Puerto Rico",
        "code": "+1"
    },
    {
        "iso": "qa",
        "name": "Qatar",
        "code": "+974"
    },
    {
        "iso": "re",
        "name": "Réunion",
        "code": "+262"
    },
    {
        "iso": "ro",
        "name": "Romania",
        "code": "+40"
    },
    {
        "iso": "ru",
        "name": "Russia",
        "code": "+7"
    },
    {
        "iso": "rw",
        "name": "Rwanda",
        "code": "+250"
    },
    {
        "iso": "ws",
        "name": "Samoa",
        "code": "+685"
    },
    {
        "iso": "sm",
        "name": "San Marino",
        "code": "+378"
    },
    {
        "iso": "st",
        "name": "São Tomé & Príncipe",
        "code": "+239"
    },
    {
        "iso": "sa",
        "name": "Saudi Arabia",
        "code": "+966"
    },
    {
        "iso": "sn",
        "name": "Senegal",
        "code": "+221"
    },
    {
        "iso": "rs",
        "name": "Serbia",
        "code": "+381"
    },
    {
        "iso": "sc",
        "name": "Seychelles",
        "code": "+248"
    },
    {
        "iso": "sl",
        "name": "Sierra Leone",
        "code": "+232"
    },
    {
        "iso": "sg",
        "name": "Singapore",
        "code": "+65"
    },
    {
        "iso": "sx",
        "name": "Sint Maarten",
        "code": "+1"
    },
    {
        "iso": "sk",
        "name": "Slovakia",
        "code": "+421"
    },
    {
        "iso": "si",
        "name": "Slovenia",
        "code": "+386"
    },
    {
        "iso": "sb",
        "name": "Solomon Islands",
        "code": "+677"
    },
    {
        "iso": "so",
        "name": "Somalia",
        "code": "+252"
    },
    {
        "iso": "za",
        "name": "South Africa",
        "code": "+27"
    },
    {
        "iso": "kr",
        "name": "South Korea",
        "code": "+82"
    },
    {
        "iso": "ss",
        "name": "South Sudan",
        "code": "+211"
    },
    {
        "iso": "es",
        "name": "Spain",
        "code": "+34"
    },
    {
        "iso": "lk",
        "name": "Sri Lanka",
        "code": "+94"
    },
    {
        "iso": "bl",
        "name": "St. Barthélemy",
        "code": "+590"
    },
    {
        "iso": "sh",
        "name": "St. Helena",
        "code": "+290"
    },
    {
        "iso": "kn",
        "name": "St. Kitts & Nevis",
        "code": "+1"
    },
    {
        "iso": "lc",
        "name": "St. Lucia",
        "code": "+1"
    },
    {
        "iso": "mf",
        "name": "St. Martin",
        "code": "+590"
    },
    {
        "iso": "pm",
        "name": "St. Pierre & Miquelon",
        "code": "+508"
    },
    {
        "iso": "vc",
        "name": "St. Vincent & Grenadines",
        "code": "+1"
    },
    {
        "iso": "sd",
        "name": "Sudan",
        "code": "+249"
    },
    {
        "iso": "sr",
        "name": "Suriname",
        "code": "+597"
    },
    {
        "iso": "sj",
        "name": "Svalbard & Jan Mayen",
        "code": "+47"
    },
    {
        "iso": "se",
        "name": "Sweden",
        "code": "+46"
    },
    {
        "iso": "ch",
        "name": "Switzerland",
        "code": "+41"
    },
    {
        "iso": "sy",
        "name": "Syria",
        "code": "+963"
    },
    {
        "iso": "tw",
        "name": "Taiwan",
        "code": "+886"
    },
    {
        "iso": "tj",
        "name": "Tajikistan",
        "code": "+992"
    },
    {
        "iso": "tz",
        "name": "Tanzania",
        "code": "+255"
    },
    {
        "iso": "th",
        "name": "Thailand",
        "code": "+66"
    },
    {
        "iso": "tl",
        "name": "Timor-Leste",
        "code": "+670"
    },
    {
        "iso": "tg",
        "name": "Togo",
        "code": "+228"
    },
    {
        "iso": "tk",
        "name": "Tokelau",
        "code": "+690"
    },
    {
        "iso": "to",
        "name": "Tonga",
        "code": "+676"
    },
    {
        "iso": "tt",
        "name": "Trinidad & Tobago",
        "code": "+1"
    },
    {
        "iso": "tn",
        "name": "Tunisia",
        "code": "+216"
    },
    {
        "iso": "tr",
        "name": "Turkey",
        "code": "+90"
    },
    {
        "iso": "tm",
        "name": "Turkmenistan",
        "code": "+993"
    },
    {
        "iso": "tc",
        "name": "Turks & Caicos Islands",
        "code": "+1"
    },
    {
        "iso": "tv",
        "name": "Tuvalu",
        "code": "+688"
    },
    {
        "iso": "ug",
        "name": "Uganda",
        "code": "+256"
    },
    {
        "iso": "ua",
        "name": "Ukraine",
        "code": "+380"
    },
    {
        "iso": "ae",
        "name": "United Arab Emirates",
        "code": "+971"
    },
    {
        "iso": "gb",
        "name": "United Kingdom",
        "code": "+44"
    },
    {
        "iso": "us",
        "name": "United States",
        "code": "+1"
    },
    {
        "iso": "uy",
        "name": "Uruguay",
        "code": "+598"
    },
    {
        "iso": "vi",
        "name": "U.S. Virgin Islands",
        "code": "+1"
    },
    {
        "iso": "uz",
        "name": "Uzbekistan",
        "code": "+998"
    },
    {
        "iso": "vu",
        "name": "Vanuatu",
        "code": "+678"
    },
    {
        "iso": "va",
        "name": "Vatican City",
        "code": "+39"
    },
    {
        "iso": "ve",
        "name": "Venezuela",
        "code": "+58"
    },
    {
        "iso": "vn",
        "name": "Vietnam",
        "code": "+84"
    },
    {
        "iso": "wf",
        "name": "Wallis & Futuna",
        "code": "+681"
    },
    {
        "iso": "eh",
        "name": "Western Sahara",
        "code": "+212"
    },
    {
        "iso": "ye",
        "name": "Yemen",
        "code": "+967"
    },
    {
        "iso": "zm",
        "name": "Zambia",
        "code": "+260"
    },
    {
        "iso": "zw",
        "name": "Zimbabwe",
        "code": "+263"
    }
];
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/index.ts [app-client] (ecmascript) <locals>", ((__turbopack_context__) => {
"use strict";

__turbopack_context__.s([]);
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$components$2f$index$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__$3c$locals$3e$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/components/index.ts [app-client] (ecmascript) <locals>");
var __TURBOPACK__imported__module__$5b$project$5d2f$apps$2f$shared$2f$design$2d$system$2f$src$2f$tokens$2f$index$2e$ts__$5b$app$2d$client$5d$__$28$ecmascript$29$__ = __turbopack_context__.i("[project]/apps/shared/design-system/src/tokens/index.ts [app-client] (ecmascript)");
;
;
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
"[project]/apps/shared/design-system/src/tokens/index.ts [app-client] (ecmascript)", ((__turbopack_context__) => {
"use strict";

/** Semantic values sampled from the final active light/gold onboarding theme. */ __turbopack_context__.s([
    "tokens",
    ()=>tokens
]);
const tokens = {
    color: {
        canvas: "#f5f6f8",
        surface: "#ffffff",
        surfaceSubtle: "#f8fafc",
        text: "#17191c",
        textSecondary: "#344054",
        muted: "#667085",
        border: "#d8dfeb",
        borderStrong: "#cbd5e4",
        action: "#cda249",
        actionHover: "#c2983e",
        actionPressed: "#b48930",
        actionText: "#211a0c",
        accent: "#916b1a",
        focus: "#b1852e",
        error: "#b42336",
        errorSurface: "#fff5f5",
        success: "#067647",
        goldSurface: "#fff4d9",
        disabled: "#eef1f5"
    },
    typography: {
        family: 'Inter, system-ui, -apple-system, "Segoe UI", Arial, sans-serif',
        size: "15px",
        lineHeight: 1.5
    },
    spacing: {
        1: "4px",
        2: "8px",
        3: "12px",
        4: "16px",
        5: "20px",
        6: "24px",
        8: "32px"
    },
    radius: {
        field: "16px",
        control: "12px",
        card: "24px",
        pill: "999px"
    },
    shadow: {
        card: "0 18px 50px #24324c0b",
        popover: "0 12px 32px #26375224",
        focus: "0 0 0 3px #cda24920"
    },
    breakpoint: {
        mobile: "540px",
        tablet: "760px",
        desktop: "1180px"
    }
};
if (typeof globalThis.$RefreshHelpers$ === 'object' && globalThis.$RefreshHelpers !== null) {
    __turbopack_context__.k.registerExports(__turbopack_context__.m, globalThis.$RefreshHelpers$);
}
}),
]})(),
"[project]/apps/shared/design-system/src/assets/futxperform-logo.webp (static in ecmascript, tag client)", ((__turbopack_context__) => {

__turbopack_context__.q("/_next/static/media/futxperform-logo.2hiix07v238_x.webp");}),
]);

//# sourceMappingURL=apps_1oewkzscf9ek3._.js.map