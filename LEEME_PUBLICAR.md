# Publicar FleetCanarias (versión web, sin servidor)

Esta carpeta (`web_dist/`) es la aplicación completa: **todo se ejecuta en el navegador del alumno** (Python + SQLite +
numpy con Pyodide/WebAssembly). No hay servidor, ni base de datos remota, ni CDN externos. Versión de esta compilación: `a4b7a33ba0cb`.

## 1. GitHub Pages
1. Cree un repositorio (p. ej. `fleetcanarias-web`) y suba **el contenido** de `web_dist/` a la raíz de la rama `main`
   (incluido el archivo oculto `.nojekyll`, imprescindible para que GitHub no ignore carpetas).
   - Por la web: arrastre los archivos (máx. 100 archivos por subida; use `git` desde consola si prefiere).
   - Por consola: `git init && git add -A && git commit -m "FleetCanarias web" && git branch -M main && git remote add origin <URL> && git push -u origin main`.
2. En *Settings > Pages* elija *Deploy from a branch*, rama `main`, carpeta `/ (root)`.
3. En 1-2 minutos estará en `https://USUARIO.github.io/REPOSITORIO/`. Todas las rutas son relativas: funciona en cualquier subcarpeta.
4. Ninguna pieza supera 25 MB (la base de datos va comprimida) y el total es inferior al límite de 1 GB del repositorio.

## 2. Insertar en Google Sites
1. En Google Sites: *Insertar > Incorporar > Por URL* y pegue la dirección de GitHub Pages (o *Código incorporado*:
   `<iframe src="https://USUARIO.github.io/REPOSITORIO/" style="width:100%;height:100vh;border:0" allow="fullscreen"></iframe>`).
2. Dentro de un iframe de terceros algunos navegadores bloquean el almacenamiento (IndexedDB / service worker). La aplicación
   sigue funcionando, pero **no conservará el trabajo al recargar**; en ese caso muestra un aviso con el enlace
   *Abrir en pestaña nueva*. Recomiende al alumnado trabajar en pestaña nueva y deje el iframe como acceso rápido.
3. Para que el iframe ocupe todo el alto, use un bloque *Incorporar* a pantalla completa o una página dedicada.

## 3. Uso en el aula
- **Primera carga:** 1-2 minutos y unos 35 MB de descarga; después queda en la caché del navegador (service worker) y también
  funciona sin conexión. Un navegador Chromium, Firefox o Safari reciente es suficiente (se recomienda Chrome/Edge).
- **Guardado:** el trabajo (base de datos de simulación, OTs, sesión de práctica) se guarda automáticamente en IndexedDB del navegador
  (indicador *Guardado hh:mm* en la cabecera). Está ligado al navegador y al equipo del alumno: no se comparte entre equipos.
  En equipos de aula con Deep Freeze o perfiles temporales se pierde al reiniciar: pida la entrega antes de cerrar.
- **Restaurar BD:** Centro de prácticas > *Restaurar la base de datos* (PIN del profesor, por defecto `1234`) vuelve a la base descargada.
- **Entregas:** *Generar Informe de Entrega* descarga dos archivos en la carpeta de Descargas del navegador:
  `P{N}_{Apellidos}_{Nombre}_{AAAAMMDD}.html` y `.json`. Recoja los `.json` en una carpeta y corríjalos con
  `python data/corregir_entregas.py CARPETA` (el formato es idéntico al de la aplicación de escritorio).
- **Actualizar:** al subir una nueva compilación, el service worker renueva la caché solo. Si cambia la base de datos base,
  el trabajo guardado de los alumnos se descarta (se vuelve a la base nueva).

## 4. Usuarios con contraseña (progreso en la nube, opcional)
Por defecto el trabajo se guarda solo en el navegador. Para que cada alumno recupere su avance desde cualquier equipo, siga
`nube/GUIA_USUARIOS_NUBE.md` (Google Apps Script en su cuenta de Google) y escriba la dirección obtenida en `config_web.json`
(`"url_nube"`). Con `"url_nube": ""` la aplicación funciona como siempre. `config_web.json` se puede editar directamente en GitHub.

## 5. Reconstruir
`python web/construir_web.py` regenera `web_dist/` (necesita el entorno de desarrollo; descarga Pyodide y los wheels la primera vez).
