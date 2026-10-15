const GHL_BASE_URL = "https://services.leadconnectorhq.com";

const ALLOWED_ORIGINS = new Set([
  "https://aydeloreabaquita.github.io",
  "http://127.0.0.1:5500",
  "http://localhost:5500"
]);

const PORTAL_FIELD_DEFINITIONS = {
  portalRole: {
    names: ["Portal Role"],
    keys: ["contact.portal_role"],
    multiple: false
  },

  portalAccessEnabled: {
    names: ["Portal Access Enabled"],
    keys: ["contact.portal_access_enabled"],
    multiple: false
  },

  passportRegion: {
    names: ["Passport-Region", "Passport Region"],
    keys: [
      "contact.passportregion",
      "contact.passport_region"
    ],
    multiple: false
  },

  passportCountry: {
    names: ["Passport Country"],
    keys: ["contact.passport_country"],
    multiple: false
  },

  visaStatus: {
    names: ["Visa Status"],
    keys: ["contact.visa_status"],
    multiple: false
  },

  playerPosition: {
    names: ["Player Position"],
    keys: ["contact.player_position"],
    multiple: true
  },

  cvUrl: {
    names: ["CV URL"],
    keys: ["contact.cv_url"],
    multiple: false
  },

  cvStatus: {
    names: ["CV Status"],
    keys: ["contact.cv_status"],
    multiple: false
  },

  videoUrl: {
    names: ["Video URL"],
    keys: ["contact.video_url"],
    multiple: false
  },

  videoStatus: {
    names: ["Video Status"],
    keys: ["contact.video_status"],
    multiple: false
  },

  paymentStatus: {
    names: ["Payment-Status", "Payment Status"],
    keys: [
      "contact.payment_status",
      "contact.paymentstatus"
    ],
    multiple: false
  },

  tmUrl: {
    names: ["TM URL"],
    keys: ["contact.tm_url"],
    multiple: false
  },

  shortlistStatus: {
    names: ["Shortlist Status"],
    keys: ["contact.shortlist_status"],
    multiple: false
  },

  partnerAccess: {
    names: ["Partner Access"],
    keys: ["contact.partner_access"],
    multiple: true
  },

  playerAvailability: {
    names: ["Player Availability"],
    keys: ["contact.player_availability"],
    multiple: false
  },

  googleDriveFolder: {
    names: ["Google Drive Folder"],
    keys: ["contact.google_drive_folder"],
    multiple: false
  }
};

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);

      if (request.method === "OPTIONS") {
        return jsonResponse(null, 204, request);
      }

      if (url.pathname === "/" && request.method === "GET") {
        return jsonResponse(
          {
            success: true,
            message: "Futxperform API is online.",
            routes: [
              "/api/health",
              "/api/config-check",
              "/api/ghl/custom-fields",
              "/api/ghl/futxperform-fields",
              "/api/ghl/contact-check",
              "/api/auth/check",
              "/api/auth/resolve-role",
              "/api/me"
            ]
          },
          200,
          request
        );
      }

      if (
        url.pathname === "/api/health" &&
        request.method === "GET"
      ) {
        return jsonResponse(
          {
            success: true,
            message: "Futxperform API is running."
          },
          200,
          request
        );
      }

      if (
        url.pathname === "/api/config-check" &&
        request.method === "GET"
      ) {
        return jsonResponse(
          {
            success: true,
            hasGhlToken: Boolean(env.GHL_PRIVATE_TOKEN),
            hasLocationId: Boolean(env.GHL_LOCATION_ID),
            hasSupabaseUrl: Boolean(env.SUPABASE_URL),
            hasSupabaseAnonKey: Boolean(
              env.SUPABASE_ANON_KEY
            ),
            hasTeamEmails: Boolean(env.TEAM_EMAILS)
          },
          200,
          request
        );
      }

      if (
        url.pathname === "/api/ghl/custom-fields" &&
        request.method === "GET"
      ) {
        return await getAllCustomFields(request, env);
      }

      if (
        url.pathname === "/api/ghl/futxperform-fields" &&
        request.method === "GET"
      ) {
        return await getFutxperformFields(
          request,
          env
        );
      }

      if (
        url.pathname === "/api/ghl/contact-check" &&
        request.method === "GET"
      ) {
        return await checkContacts(request, env);
      }

      if (
        url.pathname === "/api/auth/check" &&
        request.method === "GET"
      ) {
        const authResult =
          await requireAuthenticatedUser(
            request,
            env
          );

        if (!authResult.success) {
          return authResult.response;
        }

        return jsonResponse(
          {
            success: true,
            authenticated: true,
            user: {
              id: authResult.user.id,
              email: authResult.user.email
            }
          },
          200,
          request
        );
      }

      if (
        url.pathname === "/api/auth/resolve-role" &&
        request.method === "POST"
      ) {
        return await resolveRole(request, env);
      }

      if (
        url.pathname === "/api/me" &&
        request.method === "GET"
      ) {
        return await getCurrentPortalUser(
          request,
          env
        );
      }

      return jsonResponse(
        {
          success: false,
          error: "Route not found."
        },
        404,
        request
      );
    } catch (error) {
      console.error(
        "Unhandled Futxperform Worker error:",
        error
      );

      return jsonResponse(
        {
          success: false,
          error: "Unexpected server error."
        },
        500,
        request
      );
    }
  }
};

/*
 * GHL FIELD ROUTES
 */

async function getAllCustomFields(request, env) {
  const configurationError =
    validateGhlConfiguration(request, env);

  if (configurationError) {
    return configurationError;
  }

  const response = await fetchCustomFields(env);

  if (!response.ok) {
    return await createGhlErrorResponse(
      request,
      response,
      "Unable to retrieve GHL custom fields."
    );
  }

  const data = await response.json();

  const fields = normalizeCustomFields(
    data.customFields || []
  );

  return jsonResponse(
    {
      success: true,
      count: fields.length,
      fields
    },
    200,
    request
  );
}

async function getFutxperformFields(request, env) {
  const configurationError =
    validateGhlConfiguration(request, env);

  if (configurationError) {
    return configurationError;
  }

  const response = await fetchCustomFields(env);

  if (!response.ok) {
    return await createGhlErrorResponse(
      request,
      response,
      "Unable to retrieve Futxperform custom fields."
    );
  }

  const data = await response.json();

  const allFields = normalizeCustomFields(
    data.customFields || []
  );

  const resolvedFields = {};
  const missingFields = [];
  const duplicateMatches = {};

  for (
    const [property, definition]
    of Object.entries(PORTAL_FIELD_DEFINITIONS)
  ) {
    const matches = findMatchingFields(
      allFields,
      definition
    );

    if (!matches.length) {
      missingFields.push({
        property,
        expectedNames: definition.names,
        expectedKeys: definition.keys
      });

      continue;
    }

    const selectedField = selectBestField(
      matches,
      definition
    );

    resolvedFields[property] = {
      ...selectedField,
      multiple: definition.multiple
    };

    if (matches.length > 1) {
      duplicateMatches[property] = matches;
    }
  }

  return jsonResponse(
    {
      success: true,
      count: Object.keys(resolvedFields).length,
      expectedFields: Object.keys(
        PORTAL_FIELD_DEFINITIONS
      ).length,
      fields: resolvedFields,
      missingFields,
      duplicateMatches
    },
    200,
    request
  );
}

async function checkContacts(request, env) {
  const configurationError =
    validateGhlConfiguration(request, env);

  if (configurationError) {
    return configurationError;
  }

  const response = await searchGhlContacts(
    env,
    {
      locationId: env.GHL_LOCATION_ID,
      pageLimit: 1
    }
  );

  if (!response.ok) {
    return await createGhlErrorResponse(
      request,
      response,
      "Unable to search GHL contacts."
    );
  }

  const data = await response.json();

  const contacts = Array.isArray(data.contacts)
    ? data.contacts
    : [];

  return jsonResponse(
    {
      success: true,
      message: "GHL contact search is working.",
      returnedContacts: contacts.length,
      hasContacts: contacts.length > 0
    },
    200,
    request
  );
}

/*
 * AUTHENTICATION
 */

async function resolveRole(request, env) {
  const authResult =
    await requireAuthenticatedUser(
      request,
      env
    );

  if (!authResult.success) {
    return authResult.response;
  }

  const email = String(
    authResult.user.email || ""
  )
    .trim()
    .toLowerCase();

  if (!email) {
    return jsonResponse(
      {
        success: false,
        error:
          "The authenticated user does not have an email."
      },
      400,
      request
    );
  }

  const teamEmails = getTeamEmails(env);

  if (teamEmails.has(email)) {
    return jsonResponse(
      {
        success: true,
        role: "team",
        redirect: "/team/dashboard.html"
      },
      200,
      request
    );
  }

  const contact = await findContactByEmail(
    env,
    email
  );

  if (!contact) {
    return jsonResponse(
      {
        success: false,
        error:
          "No matching Futxperform GHL account was found."
      },
      403,
      request
    );
  }

  const fieldDefinitions =
    await resolvePortalFieldDefinitions(env);

  const customFieldMap = createContactFieldMap(
    contact.customFields || []
  );

  const portalAccess =
    getResolvedContactFieldValue(
      customFieldMap,
      fieldDefinitions.portalAccessEnabled
    );

  if (!isEnabledValue(portalAccess)) {
    return jsonResponse(
      {
        success: false,
        error:
          "Portal access is not enabled for this account."
      },
      403,
      request
    );
  }

  const portalRole = normalizeSingleValue(
    getResolvedContactFieldValue(
      customFieldMap,
      fieldDefinitions.portalRole
    )
  ).toLowerCase();

  if (portalRole === "player") {
    return jsonResponse(
      {
        success: true,
        role: "player",
        redirect: "/player/dashboard.html"
      },
      200,
      request
    );
  }

  if (portalRole === "partner") {
    return jsonResponse(
      {
        success: true,
        role: "partner",
        redirect: "/partner/players.html"
      },
      200,
      request
    );
  }

  return jsonResponse(
    {
      success: false,
      error:
        "This GHL contact does not have a valid portal role."
    },
    403,
    request
  );
}

async function getCurrentPortalUser(request, env) {
  const authResult =
    await requireAuthenticatedUser(
      request,
      env
    );

  if (!authResult.success) {
    return authResult.response;
  }

  const email = String(
    authResult.user.email || ""
  )
    .trim()
    .toLowerCase();

  const teamEmails = getTeamEmails(env);

  if (teamEmails.has(email)) {
    return jsonResponse(
      {
        success: true,
        role: "team",
        user: {
          id: authResult.user.id,
          email
        }
      },
      200,
      request
    );
  }

  const contact = await findContactByEmail(
    env,
    email
  );

  if (!contact) {
    return jsonResponse(
      {
        success: false,
        error:
          "No matching GHL contact was found."
      },
      404,
      request
    );
  }

  const fieldDefinitions =
    await resolvePortalFieldDefinitions(env);

  const customFieldMap = createContactFieldMap(
    contact.customFields || []
  );

  const portalRole = normalizeSingleValue(
    getResolvedContactFieldValue(
      customFieldMap,
      fieldDefinitions.portalRole
    )
  );

  return jsonResponse(
    {
      success: true,
      role: portalRole.toLowerCase(),
      user: {
        id: authResult.user.id,
        email
      },
      contact: {
        id: contact.id,
        name:
          `${contact.firstName || ""} ${
            contact.lastName || ""
          }`.trim(),
        email: contact.email || email
      }
    },
    200,
    request
  );
}

async function requireAuthenticatedUser(
  request,
  env
) {
  if (
    !env.SUPABASE_URL ||
    !env.SUPABASE_ANON_KEY
  ) {
    return {
      success: false,
      response: jsonResponse(
        {
          success: false,
          error:
            "Supabase authentication is not configured."
        },
        500,
        request
      )
    };
  }

  const token = getBearerToken(request);

  if (!token) {
    return {
      success: false,
      response: jsonResponse(
        {
          success: false,
          error:
            "Missing authentication token."
        },
        401,
        request
      )
    };
  }

  const response = await fetch(
    `${removeTrailingSlash(
      env.SUPABASE_URL
    )}/auth/v1/user`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: env.SUPABASE_ANON_KEY,
        Accept: "application/json"
      }
    }
  );

  if (!response.ok) {
    return {
      success: false,
      response: jsonResponse(
        {
          success: false,
          error:
            "Your login session is invalid or expired."
        },
        401,
        request
      )
    };
  }

  const user = await response.json();

  return {
    success: true,
    user
  };
}

/*
 * GHL CONTACT HELPERS
 */

async function findContactByEmail(
  env,
  email
) {
  const response = await searchGhlContacts(
    env,
    {
      locationId: env.GHL_LOCATION_ID,
      pageLimit: 10,
      filters: [
        {
          field: "email",
          operator: "eq",
          value: email
        }
      ]
    }
  );

  if (!response.ok) {
    const details = await response.text();

    console.error(
      "GHL email contact search failed:",
      response.status,
      details
    );

    return null;
  }

  const data = await response.json();

  const contacts = Array.isArray(data.contacts)
    ? data.contacts
    : [];

  return (
    contacts.find(
      (contact) =>
        String(contact.email || "")
          .trim()
          .toLowerCase() === email
    ) ||
    contacts[0] ||
    null
  );
}

async function searchGhlContacts(
  env,
  body
) {
  return fetch(
    `${GHL_BASE_URL}/contacts/search`,
    {
      method: "POST",
      headers: ghlContactHeaders(env),
      body: JSON.stringify(body)
    }
  );
}

function ghlContactHeaders(env) {
  return {
    Authorization:
      `Bearer ${env.GHL_PRIVATE_TOKEN}`,
    Version: "v3",
    Accept: "application/json",
    "Content-Type": "application/json"
  };
}

async function fetchCustomFields(env) {
  const locationId = encodeURIComponent(
    env.GHL_LOCATION_ID
  );

  return fetch(
    `${GHL_BASE_URL}/locations/${locationId}/customFields`,
    {
      method: "GET",
      headers: {
        Authorization:
          `Bearer ${env.GHL_PRIVATE_TOKEN}`,
        Version: "2023-02-21",
        Accept: "application/json"
      }
    }
  );
}

/*
 * FIELD RESOLUTION
 */

async function resolvePortalFieldDefinitions(
  env
) {
  const response = await fetchCustomFields(env);

  if (!response.ok) {
    throw new Error(
      "Unable to resolve GHL portal fields."
    );
  }

  const data = await response.json();

  const allFields = normalizeCustomFields(
    data.customFields || []
  );

  const resolved = {};

  for (
    const [property, definition]
    of Object.entries(PORTAL_FIELD_DEFINITIONS)
  ) {
    const matches = findMatchingFields(
      allFields,
      definition
    );

    if (!matches.length) {
      resolved[property] = null;
      continue;
    }

    resolved[property] = selectBestField(
      matches,
      definition
    );
  }

  return resolved;
}

function normalizeCustomFields(customFields) {
  return customFields.map((field) => ({
    id: field.id || "",
    name: field.name || "",
    fieldKey:
      field.fieldKey ||
      field.field_key ||
      "",
    dataType:
      field.dataType ||
      field.fieldType ||
      field.data_type ||
      "",
    model: field.model || "",
    folderId:
      field.folderId ||
      field.folder_id ||
      ""
  }));
}

function findMatchingFields(
  fields,
  definition
) {
  return fields.filter((field) => {
    return (
      definition.keys.includes(
        field.fieldKey
      ) ||
      definition.names.includes(field.name)
    );
  });
}

function selectBestField(
  matches,
  definition
) {
  for (const key of definition.keys) {
    const match = matches.find(
      (field) => field.fieldKey === key
    );

    if (match) {
      return match;
    }
  }

  for (const name of definition.names) {
    const match = matches.find(
      (field) => field.name === name
    );

    if (match) {
      return match;
    }
  }

  return matches[0];
}

function createContactFieldMap(
  customFields
) {
  const map = new Map();

  for (const field of customFields) {
    const id =
      field.id ||
      field.customFieldId ||
      field.fieldId ||
      "";

    const key =
      field.key ||
      field.fieldKey ||
      "";

    const value =
      field.value ??
      field.fieldValue ??
      field.field_value ??
      "";

    if (id) {
      map.set(id, value);
    }

    if (key) {
      map.set(key, value);
    }
  }

  return map;
}

function getResolvedContactFieldValue(
  fieldMap,
  fieldDefinition
) {
  if (!fieldDefinition) {
    return "";
  }

  return (
    fieldMap.get(fieldDefinition.id) ??
    fieldMap.get(fieldDefinition.fieldKey) ??
    ""
  );
}

/*
 * VALUE HELPERS
 */

function normalizeSingleValue(value) {
  if (Array.isArray(value)) {
    return String(value[0] || "").trim();
  }

  if (
    value &&
    typeof value === "object"
  ) {
    return String(
      value.value ??
      value.name ??
      value.label ??
      ""
    ).trim();
  }

  return String(value || "").trim();
}

function isEnabledValue(value) {
  if (value === true) {
    return true;
  }

  if (Array.isArray(value)) {
    return value.some(isEnabledValue);
  }

  const normalized = String(value || "")
    .trim()
    .toLowerCase();

  return [
    "true",
    "yes",
    "1",
    "enabled",
    "checked",
    "on"
  ].includes(normalized);
}

function getTeamEmails(env) {
  return new Set(
    String(env.TEAM_EMAILS || "")
      .split(",")
      .map((email) =>
        email.trim().toLowerCase()
      )
      .filter(Boolean)
  );
}

function getBearerToken(request) {
  const authorization =
    request.headers.get("Authorization") || "";

  const match = authorization.match(
    /^Bearer\s+(.+)$/i
  );

  return match ? match[1].trim() : "";
}

function removeTrailingSlash(value) {
  return String(value || "").replace(
    /\/+$/,
    ""
  );
}

/*
 * CONFIGURATION AND RESPONSES
 */

function validateGhlConfiguration(
  request,
  env
) {
  if (!env.GHL_PRIVATE_TOKEN) {
    return jsonResponse(
      {
        success: false,
        error:
          "GHL_PRIVATE_TOKEN is missing from Cloudflare."
      },
      500,
      request
    );
  }

  if (!env.GHL_LOCATION_ID) {
    return jsonResponse(
      {
        success: false,
        error:
          "GHL_LOCATION_ID is missing from Cloudflare."
      },
      500,
      request
    );
  }

  return null;
}

async function createGhlErrorResponse(
  request,
  response,
  message
) {
  const details = await response.text();

  console.error(
    "GHL API error:",
    response.status,
    details
  );

  return jsonResponse(
    {
      success: false,
      error: message,
      ghlStatus: response.status,
      details
    },
    502,
    request
  );
}

function getAllowedOrigin(request) {
  const origin =
    request.headers.get("Origin") || "";

  if (ALLOWED_ORIGINS.has(origin)) {
    return origin;
  }

  return "https://aydeloreabaquita.github.io";
}

function jsonResponse(
  data,
  status = 200,
  request
) {
  const origin = request
    ? getAllowedOrigin(request)
    : "https://aydeloreabaquita.github.io";

  return new Response(
    data === null
      ? null
      : JSON.stringify(data, null, 2),
    {
      status,
      headers: {
        "Content-Type":
          "application/json; charset=UTF-8",
        "Access-Control-Allow-Origin":
          origin,
        "Access-Control-Allow-Methods":
          "GET, POST, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers":
          "Content-Type, Authorization",
        "Cache-Control": "no-store",
        Vary: "Origin"
      }
    }
  );
}