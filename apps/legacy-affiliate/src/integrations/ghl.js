const API_VERSION = 'v3';

const GHL_ED25519_PUBLIC_KEY_DER_B64 = 'MCowBQYDK2VwAyEAi2HR1srL4o18O8BRa7gVJY7G7bupbN3H9AwJrHCDiOg=';

export async function verifyGhlSignature(rawBody, signatureB64) {
  if (!signatureB64 || signatureB64 === 'N/A') return false;
  const decode = (value) => {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  };
  try {
    const key = await crypto.subtle.importKey(
      'spki',
      decode(GHL_ED25519_PUBLIC_KEY_DER_B64),
      { name: 'Ed25519' },
      false,
      ['verify']
    );
    return crypto.subtle.verify(
      { name: 'Ed25519' },
      key,
      decode(signatureB64),
      new TextEncoder().encode(rawBody)
    );
  } catch (err) {
    console.error(JSON.stringify({ event: 'ghl_signature_verify_error', error: err.message }));
    return false;
  }
}

function headers(env) {
  if (!env.GHL_ACCESS_TOKEN) throw new Error('GHL_ACCESS_TOKEN is not configured');
  return {
    Authorization: `Bearer ${env.GHL_ACCESS_TOKEN}`,
    Version: API_VERSION,
    Accept: 'application/json',
    'Content-Type': 'application/json'
  };
}

export async function ghlRequest(env, path, init = {}) {
  const base = env.GHL_API_BASE || 'https://services.leadconnectorhq.com';
  const response = await fetch(`${base}${path}`, {
    ...init,
    headers: { ...headers(env), ...(init.headers || {}) }
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GHL ${response.status}: ${text.slice(0, 500)}`);
  }
  if (response.status === 204) return null;
  return response.json();
}

export async function sendPlayerEmail(env, player, subject, html, message) {
  if (!player?.ghl_contact_id) {
    return { skipped: true, reason: 'Player has no GHL contact ID' };
  }
  if (!env.GHL_ACCESS_TOKEN) {
    return { skipped: true, reason: 'GHL access token not configured' };
  }
  return ghlRequest(env, '/conversations/messages', {
    method: 'POST',
    body: JSON.stringify({
      type: 'Email',
      contactId: player.ghl_contact_id,
      emailFrom: env.GHL_EMAIL_FROM || undefined,
      emailTo: player.email || undefined,
      subject,
      html,
      message,
      status: 'pending'
    })
  });
}
async function getGhlPlayerFieldDefinitions(env) {
  if (!env.GHL_LOCATION_ID) {
    throw new Error('GHL_LOCATION_ID is not configured');
  }

  const data = await ghlRequest(
    env,
    `/locations/${encodeURIComponent(env.GHL_LOCATION_ID)}/customFields?model=contact`,
    { method: 'GET' }
  );

  const definitions = Array.isArray(data?.customFields)
    ? data.customFields
    : [];

  const findField = (name, fieldKey) =>
    definitions.find((field) => {
      const fieldName =
        String(field?.name || '')
          .trim()
          .toLowerCase();

      const key =
        String(
          field?.fieldKey ||
          field?.key ||
          ''
        )
          .trim()
          .toLowerCase();

      return (
        fieldName === name ||
        key === fieldKey ||
        key.endsWith(
          `.${fieldKey.split('.').pop()}`
        )
      );
    });

  const programStatus =
    findField(
      'program status',
      'contact.program_status'
    );

  const programStartDate =
    findField(
      'program start date',
      'contact.program_start_date'
    );

  if (!programStatus?.id) {
    throw new Error(
      'GHL contact custom field "Program Status" was not found.'
    );
  }

  if (!programStartDate?.id) {
    throw new Error(
      'GHL contact custom field "Program Start Date" was not found.'
    );
  }

  return {
    programStatus,
    programStartDate
  };
}

function unwrapGhlContact(payload) {
  return (
    payload?.contact ||
    payload?.data?.contact ||
    payload ||
    {}
  );
}

function getGhlCustomFieldEntry(
  contact,
  definition
) {
  const values =
    Array.isArray(contact?.customFields)
      ? contact.customFields
      : [];

  const targetId =
    String(definition?.id || '')
      .trim();

  const targetKey =
    String(
      definition?.fieldKey ||
      definition?.key ||
      ''
    )
      .trim()
      .toLowerCase();

  return (
    values.find((entry) => {
      const entryId =
        String(
          entry?.id ||
          entry?.fieldId ||
          entry?.customFieldId ||
          ''
        ).trim();

      const entryKey =
        String(
          entry?.key ||
          entry?.fieldKey ||
          ''
        )
          .trim()
          .toLowerCase();

      return (
        (
          targetId &&
          entryId === targetId
        ) ||
        (
          targetKey &&
          entryKey === targetKey
        )
      );
    }) ||
    null
  );
}

function getGhlCustomFieldValue(
  contact,
  definition
) {
  const entry =
    getGhlCustomFieldEntry(
      contact,
      definition
    );

  if (!entry) {
    return null;
  }

  const raw =
    entry.fieldValue ??
    entry.value ??
    entry.field_value ??
    entry.stringValue ??
    entry.dateValue ??
    null;

  if (Array.isArray(raw)) {
    return raw.length
      ? raw[0]
      : null;
  }

  if (
    raw &&
    typeof raw === 'object'
  ) {
    return (
      raw.value ??
      raw.name ??
      raw.label ??
      null
    );
  }

  return raw;
}

function normalizeGhlProgramStartDate(raw) {
  if (
    raw === null ||
    raw === undefined ||
    raw === ''
  ) {
    return null;
  }

  const value =
    String(raw).trim();

  const iso =
    value.match(
      /^(\d{4}-\d{2}-\d{2})/
    );

  if (iso) {
    return iso[1];
  }

  const parsed =
    new Date(value);

  if (
    Number.isNaN(
      parsed.getTime()
    )
  ) {
    console.error(
      'Invalid GHL Program Start Date:',
      value
    );

    return null;
  }

  return parsed
    .toISOString()
    .slice(0,10);
}

function normalizeGhlProgramStatus(raw) {
  const value =
    String(raw ?? '')
      .trim()
      .toLowerCase();

  if (value === 'active') {
    return 'active';
  }

  if (value === 'paused') {
    return 'paused';
  }

  if (value === 'completed') {
    return 'completed';
  }

  if (value === 'lead') {
    return 'lead';
  }

  if (value === 'inactive') {
    return 'inactive';
  }

  // Anything not explicitly Active
  // must not appear in 6th-Week Calls.
  return 'inactive';
}

async function fetchFullGhlContact(
  env,
  payload
) {
  const seed =
    unwrapGhlContact(payload);

  const ghlId =
    seed.id ||
    seed.contactId ||
    payload?.contactId ||
    payload?.id;

  if (!ghlId) {
    return {
      ghlId: null,
      contact: seed
    };
  }

  try {
    const data =
      await ghlRequest(
        env,
        `/contacts/${encodeURIComponent(ghlId)}`,
        {
          method: 'GET'
        }
      );

    return {
      ghlId,
      contact:
        unwrapGhlContact(data)
    };
  }
  catch (err) {
    console.error(
      'Unable to fetch full GHL contact:',
      ghlId,
      err?.message || err
    );

    return {
      ghlId,
      contact: seed
    };
  }
}

export async function upsertLocalPlayerFromGhl(
  env,
  payload,
  options = {}
) {
  const seed =
    unwrapGhlContact(payload);

  const resolved =
    options.contactIsFull
      ? {
          ghlId:
            seed.id ||
            seed.contactId ||
            payload?.contactId ||
            payload?.id,

          contact: seed
        }
      : await fetchFullGhlContact(
          env,
          payload
        );

  const ghlId =
    resolved.ghlId;

  const contact =
    resolved.contact;

  if (!ghlId) {
    return null;
  }

  const definitions =
    options.definitions ||
    await getGhlPlayerFieldDefinitions(
      env
    );

  const programStartDate =
    normalizeGhlProgramStartDate(
      getGhlCustomFieldValue(
        contact,
        definitions.programStartDate
      )
    );

  const playerStatus =
    normalizeGhlProgramStatus(
      getGhlCustomFieldValue(
        contact,
        definitions.programStatus
      )
    );

  const existing =
    await env.DB
      .prepare(
        `SELECT id
         FROM players
         WHERE ghl_contact_id=?
         LIMIT 1`
      )
      .bind(ghlId)
      .first();

  const id =
    existing?.id ||
    `p_ghl_${ghlId}`;

  const firstName =
    contact.firstName ||
    contact.first_name ||
    contact.name
      ?.split(' ')
      ?.[0] ||
    'Player';

  const lastName =
    contact.lastName ||
    contact.last_name ||
    contact.name
      ?.split(' ')
      .slice(1)
      .join(' ') ||
    '';

  await env.DB
    .prepare(`
      INSERT INTO players(
        id,
        workspace_id,
        ghl_contact_id,
        first_name,
        last_name,
        email,
        phone,
        program_start_date,
        player_status,
        updated_at
      )
      VALUES(
        ?,?,?,?,?,?,?,?,?,
        CURRENT_TIMESTAMP
      )

      ON CONFLICT(ghl_contact_id)
      DO UPDATE SET
        first_name=
          excluded.first_name,

        last_name=
          excluded.last_name,

        email=
          excluded.email,

        phone=
          excluded.phone,

        program_start_date=
          excluded.program_start_date,

        player_status=
          excluded.player_status,

        updated_at=
          CURRENT_TIMESTAMP
    `)
    .bind(
      id,
      'ws_futxperform',
      ghlId,
      firstName,
      lastName,
      contact.email || null,
      contact.phone || null,
      programStartDate,
      playerStatus
    )
    .run();

  return {
    id,
    ghlContactId: ghlId,
    playerStatus,
    programStartDate
  };
}
export async function upsertLocalOpportunityFromGhl(env, payload) {
  const ghlId = payload.id;
  if (!ghlId) return null;
  const contactId = payload.contactId || null;
  const player = contactId
    ? await env.DB.prepare(`SELECT id FROM players WHERE ghl_contact_id=? LIMIT 1`).bind(contactId).first()
    : null;
  const appStatus = mapOpportunityStatus(payload.status, payload.pipelineStageName || payload.stageName);
  const cents = Number.isFinite(payload.monetaryValue) ? Math.round(payload.monetaryValue * 100) : null;
  const id = `opp_ghl_${ghlId}`;
  await env.DB.prepare(`
    INSERT INTO opportunities(id,workspace_id,player_id,ghl_opportunity_id,name,pipeline_id,pipeline_stage_id,stage_name,status,monetary_value_cents,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(ghl_opportunity_id) DO UPDATE SET
      player_id=excluded.player_id,
      name=excluded.name,
      pipeline_id=excluded.pipeline_id,
      pipeline_stage_id=excluded.pipeline_stage_id,
      stage_name=excluded.stage_name,
      status=excluded.status,
      monetary_value_cents=excluded.monetary_value_cents,
      updated_at=CURRENT_TIMESTAMP
  `).bind(
    id,'ws_futxperform',player?.id || null,ghlId,payload.name || 'Opportunity',payload.pipelineId || null,
    payload.pipelineStageId || null,payload.pipelineStageName || payload.stageName || null,appStatus,cents
  ).run();
  if (appStatus==='signed' && player?.id) {
    await env.DB.prepare(`UPDATE players SET activity_type='signed',signed_at=COALESCE(signed_at,date('now')),updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(player.id).run();
  }
  return id;
}

export function mapOpportunityStatus(status, stageName = '') {
  const normalizedStage = String(stageName || '').toLowerCase();
  const normalized = String(status || '').toLowerCase();
  if (normalizedStage.includes('signed') || normalizedStage.includes('won') || normalized === 'won') return 'signed';
  if (normalized === 'lost' || normalizedStage.includes('lost')) return 'lost';
  if (normalized === 'closed' || normalizedStage.includes('closed')) return 'closed';
  return 'open';
}


export async function updateGhlPaymentStatus(env, player, value = 'Paid in Full') {
  if (!player?.ghl_contact_id) {
    throw new Error('Player is not linked to a GHL contact');
  }

  if (!env.GHL_ACCESS_TOKEN || !env.GHL_LOCATION_ID) {
    throw new Error('GHL is not configured');
  }

  let fieldId = String(env.GHL_PAYMENT_STATUS_FIELD_ID || '').trim();

  if (!fieldId) {
    const data = await ghlRequest(
      env,
      `/locations/${encodeURIComponent(env.GHL_LOCATION_ID)}/customFields?model=contact`,
      { method: 'GET' }
    );

    const fields = Array.isArray(data?.customFields)
      ? data.customFields
      : [];

    const field = fields.find((item) => {
      const name = String(item?.name || '').trim().toLowerCase();
      const key = String(item?.fieldKey || '').trim().toLowerCase();

      return (
        name === 'payment status' ||
        key === 'contact.payment_status' ||
        key.endsWith('.payment_status')
      );
    });

    fieldId = String(field?.id || '').trim();
  }

  if (!fieldId) {
    throw new Error(
      'GHL Payment Status custom field was not found. Set GHL_PAYMENT_STATUS_FIELD_ID or confirm the contact field is named "Payment Status".'
    );
  }

  const data = await ghlRequest(
    env,
    `/contacts/${encodeURIComponent(player.ghl_contact_id)}`,
    {
      method: 'PUT',
      body: JSON.stringify({
        customFields: [
          {
            id: fieldId,
            fieldValue: value
          }
        ]
      })
    }
  );

  return {
    ok: true,
    contactId: player.ghl_contact_id,
    fieldId,
    value,
    raw: data
  };
}


export async function upsertGhlContact(env, player) {
  if (!env.GHL_ACCESS_TOKEN || !env.GHL_LOCATION_ID) return { skipped: true, reason: 'GHL is not configured' };
  const data = await ghlRequest(env, '/contacts/upsert', {
    method: 'POST',
    body: JSON.stringify({
      locationId: env.GHL_LOCATION_ID,
      firstName: player.first_name,
      lastName: player.last_name || undefined,
      email: player.email || undefined,
      phone: player.phone || undefined,
      source: 'Futxperform Affiliate'
    })
  });
  const contact = data?.contact || data;
  return { id: contact?.id || contact?.contactId || null, raw: data };
}

export async function upsertGhlOpportunity(env, opportunity, player) {
  if (!env.GHL_ACCESS_TOKEN || !env.GHL_LOCATION_ID) return { skipped: true, reason: 'GHL is not configured' };
  if (!opportunity.pipeline_id || !player?.ghl_contact_id) return { skipped: true, reason: 'Pipeline or GHL player contact is missing' };
  const status = opportunity.status === 'signed' ? 'won' : opportunity.status === 'lost' ? 'lost' : opportunity.status === 'closed' ? 'abandoned' : 'open';
  const data = await ghlRequest(env, '/opportunities/upsert', {
    method: 'POST',
    body: JSON.stringify({
      locationId: env.GHL_LOCATION_ID,
      contactId: player.ghl_contact_id,
      pipelineId: opportunity.pipeline_id,
      pipelineStageId: opportunity.pipeline_stage_id || undefined,
      name: opportunity.name,
      status,
      monetaryValue: Number.isFinite(opportunity.monetary_value_cents) ? opportunity.monetary_value_cents / 100 : undefined
    })
  });
  const opp = data?.opportunity || data;
  return { id: opp?.id || opp?.opportunityId || null, raw: data };
}

export async function syncGhlPlayers(
  env,
  options = {}
) {
  if (
    !env.GHL_ACCESS_TOKEN ||
    !env.GHL_LOCATION_ID
  ) {
    throw new Error(
      'GHL is not configured. Check GHL_ACCESS_TOKEN and GHL_LOCATION_ID.'
    );
  }

  const page =
    Math.max(
      1,
      Number(options?.page || 1)
    );

  // Small batches prevent the 6th-week page
  // from hanging while GHL is being read.
  const pageLimit =
    Math.min(
      Math.max(
        Number(
          options?.pageLimit || 10
        ),
        1
      ),
      10
    );

  const definitions =
    await getGhlPlayerFieldDefinitions(
      env
    );

  const data =
    await ghlRequest(
      env,
      '/contacts/search',
      {
        method: 'POST',
        body: JSON.stringify({
          locationId:
            env.GHL_LOCATION_ID,

          page,

          pageLimit
        })
      }
    );

  const contacts =
    data?.contacts ||
    data?.data?.contacts ||
    data?.data ||
    [];

  const rows =
    Array.isArray(contacts)
      ? contacts
      : [];

  let synced = 0;
  let active = 0;
  let withProgramStartDate = 0;

  const errors = [];

  for (const seed of rows) {
    try {
      const contactId =
        seed?.id ||
        seed?.contactId;

      let fullContact = seed;

      // Some search responses are abbreviated.
      // If the custom fields are not present,
      // get the full contact.
      if (
        contactId &&
        (
          !Array.isArray(seed?.customFields) ||
          seed.customFields.length === 0
        )
      ) {
        const detail =
          await ghlRequest(
            env,
            `/contacts/${encodeURIComponent(contactId)}`,
            {
              method: 'GET'
            }
          );

        fullContact =
          unwrapGhlContact(detail);
      }

      const result =
        await upsertLocalPlayerFromGhl(
          env,
          fullContact,
          {
            definitions,
            contactIsFull: true
          }
        );

      if (result) {
        synced += 1;

        if (
          result.playerStatus ===
          'active'
        ) {
          active += 1;
        }

        if (
          result.programStartDate
        ) {
          withProgramStartDate += 1;
        }
      }
    }
    catch (err) {
      errors.push(
        err?.message ||
        String(err)
      );
    }
  }

  const totalRaw =
    data?.total ??
    data?.meta?.total ??
    data?.totalCount ??
    data?.meta?.totalCount ??
    null;

  const total =
    Number.isFinite(
      Number(totalRaw)
    ) &&
    Number(totalRaw) >= 0
      ? Number(totalRaw)
      : null;

  const hasMore =
    total !== null
      ? (
          page * pageLimit <
          total
        )
      : (
          rows.length ===
          pageLimit
        );

  const signature =
    rows
      .map(
        contact =>
          contact?.id ||
          contact?.contactId ||
          ''
      )
      .filter(Boolean)
      .join('|');

  return {
    ok: true,
    page,
    pageLimit,
    synced,
    active,
    withProgramStartDate,
    total,
    hasMore,
    nextPage:
      hasMore
        ? page + 1
        : null,
    signature,
    errors:
      errors.slice(0,5)
  };
}
export async function searchGhlContacts(env, query = '', pageLimit = 12) {
  if (!env.GHL_ACCESS_TOKEN || !env.GHL_LOCATION_ID) return [];
  const body = { locationId: env.GHL_LOCATION_ID, pageLimit: Math.min(Math.max(Number(pageLimit) || 12, 1), 50) };
  if (String(query || '').trim()) body.query = String(query).trim();
  const data = await ghlRequest(env, '/contacts/search', { method:'POST', body: JSON.stringify(body) });
  const contacts = data?.contacts || data?.data?.contacts || data?.data || [];
  return Array.isArray(contacts) ? contacts : [];
}

export async function deleteGhlOpportunity(env, opportunityId) {
  if (!opportunityId || !env.GHL_ACCESS_TOKEN) return { skipped: true, reason: 'GHL opportunity or access token is missing' };
  await ghlRequest(env, `/opportunities/${encodeURIComponent(opportunityId)}`, { method: 'DELETE' });
  return { ok: true };
}

