(() => {
  const C = window.CONTENIDO || {};
  const T = window.TEXTOS;
  const raiz = document.documentElement.dataset.raiz || '';
  const idioma = document.documentElement.lang;
  const $ = (id) => document.getElementById(id);

  // Un texto puede ser una cadena o { es, en, fr }; si falta la traducción, se usa el español.
  const tr = (v) => (v && typeof v === 'object' ? v[idioma] || v.es || v.en || v.fr || '' : v || '');
  const ruta = (p) => (/^(https?|blob):/.test(p) ? p : raiz + p);

  function el(etiqueta, atributos = {}, ...hijos) {
    const n = document.createElement(etiqueta);
    for (const [k, v] of Object.entries(atributos)) {
      if (v === '' || v == null || v === false) continue;
      n.setAttribute(k, v === true ? '' : v);
    }
    n.append(...hijos.filter((h) => h !== '' && h != null));
    return n;
  }

  // Convierte un enlace de Instagram o YouTube en la dirección de su reproductor.
  function incrustar(enlace = '') {
    const ig = enlace.match(/instagram\.com\/(?!share\/)(?:[\w.]+\/)?(?:reels?|p|tv)\/([\w-]+)/);
    if (ig) return { tipo: 'instagram', src: `https://www.instagram.com/reel/${ig[1]}/embed/` };
    const yt = enlace.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})/);
    if (yt) return { tipo: 'youtube', src: `https://www.youtube-nocookie.com/embed/${yt[1]}?autoplay=1&rel=0` };
    return null;
  }

  // Solo suena un vídeo a la vez: al abrir uno, la pantalla anterior vuelve a su imagen.
  let cerrarAnterior = null;

  function montar(pantalla, video) {
    const ext = video.archivo ? null : incrustar(video.enlace);
    const titulo = tr(video.titulo);
    const imagen = () => (video.imagen ? el('img', { src: ruta(video.imagen), alt: '', loading: 'lazy' }) : '');

    function cerrar() {
      pantalla.className = 'pantalla';
      pantalla.style.backgroundImage = '';
      if (!video.archivo && !ext) {
        pantalla.className = 'pantalla foto'; // sin vídeo, la imagen sale entera
        pantalla.replaceChildren(video.imagen ? el('img', { src: ruta(video.imagen), alt: titulo, loading: 'lazy' }) : '');
        return;
      }
      const deInstagram = ext?.tipo === 'instagram';
      const boton = el('button', { type: 'button', class: 'abrir' }, imagen(),
        el('span', { class: 'mando' },
          el('span', { class: 'orden' }, el('span', { class: 'play', 'aria-hidden': 'true' }), deInstagram ? T.cargar : T.ver),
          el('span', { class: 'oculto' }, titulo),
          deInstagram ? el('span', { class: 'aviso' }, T.aviso) : ''));
      boton.addEventListener('click', abrir);
      pantalla.replaceChildren(boton);
    }

    function abrir() {
      if (cerrarAnterior && cerrarAnterior !== cerrar) cerrarAnterior();
      cerrarAnterior = cerrar;
      if (video.archivo) {
        const tramo = video.inicio || video.fin ? `#t=${video.inicio || 0}${video.fin ? `,${video.fin}` : ''}` : '';
        const v = el('video', { src: ruta(video.archivo) + tramo, poster: video.imagen ? ruta(video.imagen) : '', controls: true, playsinline: true, 'aria-label': titulo });
        v.addEventListener('loadedmetadata', () => pantalla.classList.toggle('vertical', v.videoHeight > v.videoWidth));
        v.addEventListener('error', () => pantalla.replaceChildren(el('p', { class: 'fallo' }, T.error)));
        pantalla.className = 'pantalla archivo';
        pantalla.replaceChildren(v);
        v.focus({ preventScroll: true });
        v.play().catch(() => {}); // Si el navegador lo bloquea, quedan los controles.
      } else if (ext?.tipo === 'youtube' && location.protocol === 'file:') {
        // YouTube rechaza las páginas abiertas con doble clic (error 153). En internet sí funciona.
        const enlace = el('a', { href: video.enlace, target: '_blank', rel: 'noopener' }, T.youtube);
        pantalla.replaceChildren(el('p', { class: 'fallo' }, T.local, ' ', enlace));
        enlace.focus({ preventScroll: true });
      } else if (ext) {
        // La imagen se queda a la vista hasta que carga el reproductor externo.
        pantalla.className = `pantalla ${ext.tipo} cargando`;
        pantalla.style.backgroundImage = video.imagen ? `url("${ruta(video.imagen)}")` : '';
        const f = el('iframe', { src: ext.src, title: titulo, allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture', allowfullscreen: true, referrerpolicy: 'strict-origin-when-cross-origin' });
        f.addEventListener('load', () => {
          pantalla.classList.remove('cargando');
          pantalla.style.backgroundImage = '';
        });
        pantalla.replaceChildren(f);
        f.focus({ preventScroll: true });
      }
    }

    cerrar();
    return abrir;
  }

  // Instagram comunica la altura real de su reproductor. Los vídeos verticales se estrechan para caber en la ventana.
  addEventListener('message', (e) => {
    if (e.origin !== 'https://www.instagram.com') return;
    let d = e.data;
    try { if (typeof d === 'string') d = JSON.parse(d); } catch { return; }
    const alto = d?.type === 'MEASURE' && Number(d.details?.height);
    if (!alto) return;
    for (const f of document.querySelectorAll('.instagram iframe')) {
      if (f.contentWindow !== e.source) continue;
      f.style.height = `${Math.ceil(alto)}px`;
      if (alto > innerHeight * 0.85 && f.clientWidth > 400) f.style.maxWidth = '380px';
    }
  });

  // ——— Mi historia: el botón de la portada abre el vídeo
  const primer = $('primer');
  if (primer) {
    const abrir = montar(primer, C.historia || {});
    $('empezar')?.addEventListener('click', (e) => {
      e.preventDefault();
      abrir();
      primer.scrollIntoView({ block: 'center' });
    });
    for (const v of C.infancia || []) {
      const p = el('div');
      $('infancia').append(el('figure', {}, p, el('figcaption', {}, v.ano ? el('b', {}, v.ano) : '', tr(v.titulo))));
      montar(p, v);
    }
  }

  // ——— Vídeos: monitor y lista
  const pantalla = $('pantalla');
  const videos = pantalla ? C.videos || [] : [];
  const lista = $('escaleta');

  function elegir(i, reproducir) {
    const v = videos[i];
    const abrir = montar(pantalla, v);
    $('ficha-titulo').textContent = tr(v.titulo);
    $('ficha-texto').textContent = tr(v.texto);
    $('ficha-datos').textContent = [v.programa, tr(v.lugar), v.ano].filter(Boolean).join(', ');
    const enlace = $('ficha-enlace');
    enlace.hidden = !/instagram\.com/.test(v.enlace || '');
    if (!enlace.hidden) enlace.href = v.enlace;
    lista.querySelectorAll('button').forEach((b, n) => b.setAttribute('aria-pressed', n === i));
    if (!reproducir) return;
    abrir();
    const alto = pantalla.getBoundingClientRect();
    if (alto.top < 0 || alto.top > innerHeight * 0.5) pantalla.scrollIntoView({ block: 'start' });
  }

  videos.forEach((v, i) => {
    const boton = el('button', { type: 'button' },
      v.imagen ? el('img', { src: ruta(v.imagen), alt: '', loading: 'lazy' }) : el('span', { class: 'sin-imagen' }),
      el('span', { class: 'que' }, el('strong', {}, tr(v.titulo)), el('span', {}, [v.programa, v.ano].filter(Boolean).join(', '))),
      v.duracion ? el('span', { class: 'dura' }, v.duracion) : '');
    boton.addEventListener('click', () => elegir(i, true));
    lista.append(el('li', {}, boton));
  });
  if (videos.length) elegir(0, false);

  // ——— Fotos: filas ajustadas al ancho, sin recortar, sea cual sea el número de fotos
  const ALTO = 0.42; // alto ideal de una fila, en proporción al ancho de la página
  const fotos = ($('fotos') && C.fotos || []).map((f) => {
    const img = el('img', { src: ruta(f.imagen), alt: tr(f.pie), width: f.ancho, height: f.alto, loading: 'lazy' });
    const figura = el('figure', {}, img, tr(f.pie) ? el('figcaption', {}, tr(f.pie), f.credito ? el('small', {}, f.credito) : '') : '');
    const foto = { figura, r: f.ancho && f.alto ? f.ancho / f.alto : 0.8 };
    if (!f.alto) img.addEventListener('load', () => { foto.r = img.naturalWidth / img.naturalHeight; repartir(); });
    return foto;
  });

  function repartir() {
    // mejor[j]: el reparto más regular de las j primeras fotos.
    const mejor = [{ coste: 0, filas: [] }];
    for (let j = 1; j <= fotos.length; j++) {
      for (let i = j - 1, suma = 0; i >= 0; i--) {
        suma += fotos[i].r;
        const coste = mejor[i].coste + (1 / suma - ALTO) ** 2;
        if (!mejor[j] || coste < mejor[j].coste) mejor[j] = { coste, filas: [...mejor[i].filas, [i, j, 1 / suma]] };
      }
    }
    $('fotos').replaceChildren(...mejor.at(-1).filas.map(([i, j, alto]) => {
      const fila = el('div', { class: alto > 0.64 ? 'fila suelta' : 'fila', style: `--alto:${Math.min(alto, 0.64)}` });
      for (const { figura, r } of fotos.slice(i, j)) {
        figura.style.setProperty('--r', r);
        fila.append(figura);
      }
      return fila;
    }));
  }
  if (fotos.length) repartir();
  else if ($('fotos')) $('fotos').hidden = true;

  // ——— Portada y contacto
  const portada = $('portada');
  // El punto de encuadre (la cara, marcada en el admin) se lleva al centro y al primer tercio, por encima del nombre.
  function encuadrar() {
    const { clientWidth: w, clientHeight: h, naturalWidth: nw, naturalHeight: nh } = portada;
    if (!nw || !h) return;
    const escala = Math.max(w / nw, h / nh);
    const eje = (punto, total, caja, destino) =>
      (total - caja > 1 ? Math.min(1, Math.max(0, ((punto / 100) * total - destino * caja) / (total - caja))) * 100 : 50);
    const [x, y] = C.encuadre || [50, 25];
    portada.style.objectPosition = `${eje(x, nw * escala, w, 0.5)}% ${eje(y, nh * escala, h, 0.3)}%`;
  }
  portada.addEventListener('load', encuadrar);
  new ResizeObserver(encuadrar).observe(portada);
  if (C.correo) {
    for (const a of document.querySelectorAll('[data-asunto]')) {
      a.href = `mailto:${C.correo}?subject=${encodeURIComponent(a.dataset.asunto)}`;
      a.closest('[hidden]')?.removeAttribute('hidden');
    }
    $('direccion').textContent = C.correo;
  }
})();
