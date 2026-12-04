const fs = require('node:fs');
const path = require('node:path');
const { esDireccionDelKit, esClaveDeAplicacion, normalizarClave } = require('./gmail');

// La cuenta de Gmail vive en correo.json, en la carpeta de datos de la app y
// fuera del repositorio. La contraseña de aplicación se guarda cifrada con el
// cifrador que se le pase (safeStorage en la app) y se descifra justo antes de
// usarla; nunca queda en una variable del módulo.

const DOMINIOS_DE_GMAIL = /@(gmail|googlemail)\.com$/i;

function crearAlmacen(ruta, cifrador) {
  function leerArchivo() {
    try {
      const datos = JSON.parse(fs.readFileSync(ruta, 'utf8'));
      return datos && datos.version === 1 && typeof datos.usuario === 'string' && typeof datos.clave === 'string' ? datos : null;
    } catch {
      return null;
    }
  }

  // Temporal y rename: un corte a mitad de la escritura no deja el archivo a medias.
  function escribirAtomico(datos) {
    fs.mkdirSync(path.dirname(ruta), { recursive: true });
    const temporal = `${ruta}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(temporal, JSON.stringify(datos, null, 2), { mode: 0o600 });
      fs.renameSync(temporal, ruta);
    } catch (error) {
      fs.rmSync(temporal, { force: true });
      throw error;
    }
  }

  return {
    // Devuelve { usuario, aviso }; aviso es null salvo que la dirección no sea de Gmail.
    guardarCuenta(usuario, clave) {
      const direccion = typeof usuario === 'string' ? usuario.trim() : '';
      if (!esDireccionDelKit(direccion)) throw new Error('Esa no es una dirección de correo válida.');
      if (!esClaveDeAplicacion(clave)) throw new Error('Debe ser la contraseña de aplicación de 16 letras, no tu contraseña normal');
      if (!cifrador.disponible()) throw new Error('No puedo cifrar la contraseña en este equipo; no la guardé');
      const cifrada = Buffer.from(cifrador.cifrar(normalizarClave(clave))).toString('base64');
      escribirAtomico({ version: 1, usuario: direccion, clave: cifrada });
      const aviso = DOMINIOS_DE_GMAIL.test(direccion) ? null : 'Esta dirección no es de Gmail; solo funciona si es una cuenta de Google Workspace.';
      return { usuario: direccion, aviso };
    },

    // Sin la clave: es lo único que puede salir hacia la interfaz.
    leerCuenta() {
      const datos = leerArchivo();
      return datos ? { usuario: datos.usuario } : null;
    },

    obtenerClave() {
      const datos = leerArchivo();
      if (!datos) throw new Error('Todavía no configuraste tu Gmail en Ajustes.');
      if (!cifrador.disponible()) throw new Error('No puedo descifrar la contraseña en este equipo.');
      try {
        return cifrador.descifrar(Buffer.from(datos.clave, 'base64'));
      } catch {
        throw new Error('No pude descifrar la contraseña guardada; vuelve a guardarla en Ajustes.');
      }
    },

    // Es un archivo propio de la app, no de una carpeta del usuario.
    borrarCuenta() {
      fs.rmSync(ruta, { force: true });
    },
  };
}

module.exports = { crearAlmacen };
