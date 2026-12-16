// Lee la web en GitHub y publica los cambios. La clave solo se envía a api.github.com.
const REPOSITORIO = 'https://api.github.com/repos/Kroonys/portfolio-alejandro';
const RAMA = 'main';
const CONTENIDO = ['contenido.js', 'admin/textos.json'];
// Sin esto, GitHub firmaría los cambios con el correo personal del dueño de la clave.
const FIRMA = { name: 'Admin de la web', email: '255952731+Kroonys@users.noreply.github.com' };

const enBase64 = (archivo) => new Promise((ok, mal) => {
  const lector = new FileReader();
  lector.onload = () => ok(lector.result.slice(lector.result.indexOf(',') + 1));
  lector.onerror = () => mal(new Error('No se ha podido leer uno de los archivos. Vuelve a añadirlo.'));
  lector.readAsDataURL(archivo);
});

export function conectar(clave) {
  let leido;                 // la web tal como estaba al leerla
  const subidos = new Map(); // archivo → identificador en GitHub: un reintento no lo sube otra vez

  async function pedir(metodo, ruta, cuerpo, formato = 'application/vnd.github+json') {
    let r;
    try {
      r = await fetch(REPOSITORIO + ruta, {
        method: metodo,
        cache: 'no-store',
        headers: { Authorization: `Bearer ${clave}`, Accept: formato, 'X-GitHub-Api-Version': '2022-11-28' },
        body: cuerpo && JSON.stringify(cuerpo),
      });
    } catch {
      throw new Error('No hay conexión con GitHub. Tus cambios siguen aquí: prueba otra vez en un momento.');
    }
    if (r.ok) return r;
    const { message = '' } = await r.json().catch(() => ({}));
    const acceso = (texto) => Object.assign(new Error(texto), { acceso: true });
    if (r.status === 401) throw acceso('La clave no es correcta o ha caducado. Cópiala entera o pide otra.');
    if (r.status === 429 || (r.status === 403 && /rate limit/i.test(message))) throw new Error('GitHub pide una pausa. Prueba otra vez dentro de unos minutos.');
    if (r.status === 403 || r.status === 404) throw acceso('Esta clave no tiene permiso para cambiar la web.');
    throw Object.assign(new Error(`GitHub no ha aceptado el cambio (${r.status}${message && `: ${message}`}).`), { codigo: r.status });
  }
  const json = async (...args) => (await pedir(...args)).json();

  async function leerArbol(commit, arbol) {
    const { tree } = await json('GET', `/git/trees/${arbol}?recursive=1`);
    return { commit, arbol, archivos: new Map(tree.filter((f) => f.type === 'blob').map((f) => [f.path, f.sha])) };
  }
  async function leerUltimo() {
    const commit = (await json('GET', `/git/ref/heads/${RAMA}`)).object.sha;
    return leerArbol(commit, (await json('GET', `/git/commits/${commit}`)).tree.sha);
  }

  return {
    // Guardar un texto suelto no cambia la web, pero solo funciona con permiso de escritura.
    comprobar: () => pedir('POST', '/git/blobs', { content: 'acceso', encoding: 'utf-8' }),

    async leer() {
      leido = await leerUltimo();
      return Promise.all(CONTENIDO.map(async (ruta) =>
        (await pedir('GET', `/git/blobs/${leido.archivos.get(ruta)}`, null, 'application/vnd.github.raw+json')).text()));
    },

    // `cambios`: ruta → texto o archivo. `sobra(ruta)`: archivos que se borran de la web.
    async publicar(cambios, sobra, alSubir) {
      const hojas = [];
      const total = [...cambios.values()].filter((c) => typeof c !== 'string').length;
      let n = 0;
      for (const [path, contenido] of cambios) {
        const hoja = { path, mode: '100644', type: 'blob' };
        if (typeof contenido === 'string') {
          hojas.push({ ...hoja, content: contenido });
          continue;
        }
        alSubir(++n, total);
        if (!subidos.has(contenido)) {
          subidos.set(contenido, (await json('POST', '/git/blobs', { content: await enBase64(contenido), encoding: 'base64' })).sha);
        }
        hojas.push({ ...hoja, sha: subidos.get(contenido) });
      }

      for (let intento = 1; ; intento++) {
        const borradas = [...leido.archivos.keys()].filter(sobra).map((path) => ({ path, mode: '100644', type: 'blob', sha: null }));
        const arbol = (await json('POST', '/git/trees', { base_tree: leido.arbol, tree: [...hojas, ...borradas] })).sha;
        const commit = (await json('POST', '/git/commits', { message: 'Cambios desde el admin', tree: arbol, parents: [leido.commit], author: FIRMA, committer: FIRMA })).sha;
        try {
          await pedir('PATCH', `/git/refs/heads/${RAMA}`, { sha: commit });
          leido = await leerArbol(commit, arbol);
          return;
        } catch (e) {
          // 422: la web ha cambiado mientras tanto. Si el cambio no toca el contenido, se publica encima.
          if (e.codigo !== 422 || intento > 1) throw e;
          const ahora = await leerUltimo();
          if ([...CONTENIDO, 'admin/plantilla.js'].some((ruta) => ahora.archivos.get(ruta) !== leido.archivos.get(ruta))) {
            throw new Error('La web ha cambiado desde que abriste esta página. Recárgala: aquí se guardan tus cambios.');
          }
          leido = ahora;
        }
      }
    },
  };
}
