// Função injetada numa aba do CRIS via chrome.scripting.executeScript({ func }) (mundo isolado basta:
// o IndexedDB é da origem, não do mundo). Ela é serializada sozinha: NÃO pode usar imports.
//
// Lê a sessão que o SDK do Firebase do próprio CRIS guarda no IndexedDB (persistência padrão,
// banco "firebaseLocalStorageDb") e devolve uid e token de acesso. O token só é usado pelo popup,
// em memória, para ler o Firestore do CRIS; nada é gravado. O refreshToken nunca sai da página.

export async function crisSessionAction() {
  const fail = (code, message) => ({ ok: false, code, message });

  let records;
  try {
    records = await new Promise((resolve, reject) => {
      const open = indexedDB.open('firebaseLocalStorageDb');
      open.onerror = () => reject(open.error);
      open.onupgradeneeded = () => {
        // o banco não existia: nunca houve login neste navegador
        open.transaction.abort();
        resolve([]);
      };
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains('firebaseLocalStorage')) {
          db.close();
          resolve([]);
          return;
        }
        const req = db.transaction('firebaseLocalStorage', 'readonly').objectStore('firebaseLocalStorage').getAll();
        req.onsuccess = () => {
          db.close();
          resolve(req.result || []);
        };
        req.onerror = () => reject(req.error);
      };
    });
  } catch (e) {
    return fail('no-db', 'Não consegui ler a sessão do CRIS: ' + (e && e.message ? e.message : String(e)));
  }

  const rec = records.find((r) => r && typeof r.fbase_key === 'string' && r.fbase_key.indexOf('firebase:authUser:') === 0);
  const user = rec && rec.value;
  if (!user || !user.uid) return fail('no-login', 'Você não está logado no CRIS. Entre na sua conta e abra a extensão de novo.');

  const sts = user.stsTokenManager || {};
  if (!sts.accessToken) return fail('no-token', 'A sessão do CRIS está incompleta. Recarregue a página do CRIS e tente de novo.');
  if (Number(sts.expirationTime) && Number(sts.expirationTime) < Date.now() + 60000) {
    return fail('expired', 'A sessão do CRIS expirou. Recarregue a página do CRIS (ela renova o login) e tente de novo.');
  }

  return {
    ok: true,
    uid: user.uid,
    email: user.email || '',
    displayName: user.displayName || '',
    idToken: sts.accessToken,
  };
}
