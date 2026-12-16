// Leitura de fichas do C.R.I.S. pela API REST pública do Firestore.
// Fichas não privadas são legíveis sem autenticação; nenhuma chave é necessária.

export const CRIS_PROJECT = 'cris-ordem-paranormal';

/** Converte um valor tipado do Firestore REST ({stringValue}, {mapValue}...) em JS puro. */
export function unwrapFirestore(v) {
  if (v == null || typeof v !== 'object') return v;
  const t = Object.keys(v)[0];
  switch (t) {
    case 'mapValue':
      return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, unwrapFirestore(x)]));
    case 'arrayValue':
      return (v.arrayValue.values || []).map(unwrapFirestore);
    case 'integerValue':
    case 'doubleValue':
      return Number(v[t]);
    case 'nullValue':
      return null;
    default:
      return v[t]; // stringValue, booleanValue, timestampValue, referenceValue, geoPointValue, bytesValue
  }
}

/** Extrai o id do agente de uma URL do CRIS (https://crisordemparanormal.com/agente/<id>). */
export function crisIdFromUrl(url) {
  const m = /crisordemparanormal\.com\/agente\/([A-Za-z0-9]+)/.exec(String(url || ''));
  return m ? m[1] : null;
}

/** Aceita o link do agente ou só o id colado pelo usuário. Devolve o id ou null. */
export function crisIdFromInput(input) {
  const v = String(input || '').trim();
  return crisIdFromUrl(v) || (/^[A-Za-z0-9]{8,40}$/.test(v) ? v : null);
}

export class CrisFetchError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const DOCS_URL = `https://firestore.googleapis.com/v1/projects/${CRIS_PROJECT}/databases/(default)/documents`;

const authHeaders = (idToken) => (idToken ? { Authorization: `Bearer ${idToken}` } : {});

/** Documento REST do Firestore -> objeto puro com `id`. */
export function unwrapDocument(doc) {
  const data = unwrapFirestore({ mapValue: { fields: (doc && doc.fields) || {} } });
  const id = String((doc && doc.name) || '').split('/').pop();
  if (!data.id && id) data.id = id;
  return data;
}

/**
 * Busca e desembrulha characters/<id>. `fetchImpl` permite injetar fetch nos testes.
 * Com `idToken` (sessão do dono no CRIS), também lê fichas privadas.
 */
export async function fetchCrisCharacter(id, fetchImpl = fetch, idToken = null) {
  const res = await fetchImpl(`${DOCS_URL}/characters/${encodeURIComponent(id)}`, { headers: authHeaders(idToken) });
  if (res.status === 403 || res.status === 401) {
    throw new CrisFetchError(idToken
      ? 'Sem permissão para ler esta ficha do CRIS: ela é privada e não pertence à conta logada.'
      : 'Esta ficha do CRIS é privada. Entre no CRIS com a conta dona da ficha e tente de novo, ou torne-a pública.', res.status);
  }
  if (res.status === 404) throw new CrisFetchError('Ficha não encontrada no CRIS.', 404);
  if (!res.ok) throw new CrisFetchError(`Erro ${res.status} ao ler a ficha do CRIS.`, res.status);
  const data = unwrapDocument(await res.json());
  if (!data.id) data.id = id;
  return data;
}

/** Corpo do runQuery: a mesma consulta da tela "Meus agentes" do CRIS (characters where uid == <uid>). */
export function ownerQuery(uid) {
  return {
    structuredQuery: {
      from: [{ collectionId: 'characters' }],
      where: { fieldFilter: { field: { fieldPath: 'uid' }, op: 'EQUAL', value: { stringValue: String(uid) } } },
    },
  };
}

const timeOf = (c) => {
  const t = c && c.timestamp;
  const ms = typeof t === 'string' ? Date.parse(t) : t && t.seconds ? t.seconds * 1000 : 0;
  return Number.isFinite(ms) ? ms : 0;
};

/**
 * Todas as fichas da conta logada no CRIS (inclusive as privadas), da mais recente para a mais antiga.
 * Precisa do token da sessão do dono; o token não é guardado.
 */
export async function listCrisCharacters(uid, idToken, fetchImpl = fetch) {
  if (!uid || !idToken) throw new CrisFetchError('Entre na sua conta do CRIS para listar as suas fichas.', 401);
  const res = await fetchImpl(`${DOCS_URL}:runQuery`, {
    method: 'POST',
    headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders(idToken)),
    body: JSON.stringify(ownerQuery(uid)),
  });
  if (res.status === 401 || res.status === 403) {
    throw new CrisFetchError('O CRIS recusou o acesso. Recarregue a página do CRIS (a sessão pode ter expirado) e tente de novo.', res.status);
  }
  if (!res.ok) throw new CrisFetchError(`Erro ${res.status} ao listar as fichas no CRIS.`, res.status);
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => r && r.document)
    .map((r) => unwrapDocument(r.document))
    .sort((a, b) => timeOf(b) - timeOf(a));
}

/** Arquivo de backup com várias fichas. */
export function makeBackup(characters, now = new Date()) {
  return {
    format: 'cris-backup',
    version: 1,
    exportedAt: now.toISOString(),
    source: 'https://crisordemparanormal.com',
    count: characters.length,
    characters,
  };
}

/** Aceita um backup (várias fichas) ou uma ficha solta. Devolve a lista de fichas válidas. */
export function charactersFromJson(json) {
  const list = json && Array.isArray(json.characters) ? json.characters : [json];
  return list.filter((c) => c && typeof c === 'object' && c.attributes && Array.isArray(c.skills));
}
