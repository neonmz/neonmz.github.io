import type { ControlKey } from "./types";

export const es: Partial<Record<ControlKey, string>> = {
	title: "Panel de control",
	description:
		"Ajusta cómo este sitio almacena en caché, precarga y se ve. Todo se guarda localmente en tu navegador.",
	intro:
		"Estos interruptores solo afectan a tu navegador. Las opciones de caché se aplican al Service Worker de inmediato.",
	tabCache: "Caché y privacidad",
	tabDebug: "Depuración",
	tabAppearance: "Apariencia",
	tabLanguage: "Idioma",
	tabAdvanced: "Avanzado",
	cacheTitle: "Caché, sin conexión y privacidad",
	cacheDesc:
		"Controla cómo el Service Worker precarga, actualiza, gestiona el modo sin conexión y bloquea solicitudes de terceros.",
	prefetchOnInstall: "Precarga completa al instalar",
	prefetchOnInstallDesc:
		"Descarga todo el manifiesto al instalar el Service Worker. Desactívalo para ahorrar ancho de banda.",
	groupPrefetch: "Precarga de imágenes enlazadas",
	groupPrefetchDesc:
		"Al abrir una imagen de un grupo, obtiene el resto del grupo en segundo plano.",
	backgroundSync: "Actualizaciones en segundo plano",
	backgroundSyncDesc:
		"Comprueba el manifiesto periódicamente y tras navegar, y actualiza en silencio los archivos cambiados.",
	memoryCache: "Caché en memoria",
	memoryCacheDesc:
		"Mantiene respuestas frecuentes en memoria para evitar lecturas de disco. Recomendado.",
	outsideManifest: "Cachear archivos fuera del manifiesto",
	outsideManifestDesc:
		"Guarda bajo demanda recursos del mismo origen que no aparecen en el manifiesto.",
	imageTtl: "Vida de imágenes remotas",
	imageTtlDesc:
		"Cuánto tiempo permanecen frescas las imágenes de otro origen (incluido el fondo aleatorio).",
	imageRefresh: "Actualizar imágenes en segundo plano",
	imageRefreshDesc:
		"Sirve la imagen en caché de inmediato y la actualiza en segundo plano al caducar.",
	offlineFallback: "Ir a inicio sin conexión",
	offlineFallbackDesc:
		"Muestra la página de inicio en lugar de una pantalla en blanco cuando no se puede acceder a una página sin conexión.",
	blockThirdParty: "Bloquear recursos de terceros",
	blockThirdPartyDesc:
		"Bloquea todas las solicitudes de otro origen (imágenes, scripts, estilos, medios…) y devuelve marcadores seguros para proteger tu privacidad.",
	thirdPartyAllowTitle: "Lista blanca de terceros",
	thirdPartyAllowDesc:
		"Los hosts bloqueados por el Service Worker aparecen aquí pero permanecen desactivados hasta que los actives. También puedes añadir hosts, comodines, orígenes o URLs completas manualmente. Haz clic en un host registrado para ver todas las URLs bloqueadas.",
	thirdPartyAllowPlaceholder:
		"Host, *.example.com, https://origin o URL completa",
	thirdPartyAllowAdd: "Añadir",
	thirdPartyAllowInvalid:
		"Introduce un host válido, comodín (*.example.com), origen http(s) o URL completa.",
	thirdPartyAllowEmpty: "Aún no hay hosts de terceros bloqueados registrados.",
	thirdPartyAllowLoading: "Cargando hosts bloqueados…",
	thirdPartyAllowRecorded: "registrado por SW",
	thirdPartyAllowManual: "manual",
	thirdPartyAllowRemove: "Eliminar",
	thirdPartyAllowRefresh: "Actualizar",
	thirdPartyAllowUrls: "URLs",
	thirdPartyAllowUrlsLoading: "Cargando URLs bloqueadas…",
	thirdPartyAllowNoUrls: "Aún no hay detalles de URL bloqueada para este host.",
	thirdPartyAllowLastSeen: "último bloqueo",
	thirdPartyAllowRetention:
		"Los registros de más de 7 días se eliminan automáticamente.",
	actionsTitle: "Mantenimiento",
	actionCheck: "Buscar actualizaciones",
	actionPrecache: "Precargar todo",
	actionFill: "Rellenar archivos faltantes",
	actionHeaders: "Recargar reglas de cabeceras",
	actionClear: "Limpiar caché y reconstruir",
	actionReregister: "Volver a registrar el Service Worker",
	actionRunning: "Trabajando…",
	actionDone: "Hecho",
	actionFailed: "Error",
	clearConfirm:
		"¿Borrar todos los archivos en caché y descargarlos de nuevo? Se conservan tus ajustes.",
	reregisterConfirm:
		"¿Anular el registro y volver a registrar el Service Worker? La página se recargará.",
	statusTitle: "Estado",
	statusManifest: "Entradas del manifiesto",
	statusCached: "Archivos en caché",
	statusHitRate: "Tasa de aciertos",
	statusQueue: "Cola de red",
	statusOnline: "En línea",
	statusOffline: "Sin conexión",
	statusNetwork: "Conexión",
	statusSw: "Service Worker",
	statusSwActive: "Activo",
	statusSwNone: "Inactivo",
	appearanceTitle: "Apariencia",
	appearanceDesc: "Color del tema, fondo y comodidad de lectura.",
	themeColorLabel: "Color del tema",
	reset: "Restablecer",
	themeMode: "Modo de color",
	background: "Fondo aleatorio",
	backgroundDesc: "Muestra la imagen de fondo anime elegida al azar.",
	refreshBackground: "Actualizar fondo ahora",
	backgroundBlur: "Desenfoque de fondo",
	backgroundBlurDesc:
		"Desenfoca el fondo para que el texto siga siendo legible.",
	reduceMotion: "Reducir movimiento",
	reduceMotionDesc: "Desactiva transiciones y animaciones de la página.",
	codeWrap: "Ajustar bloques de código",
	codeWrapDesc:
		"Ajusta las líneas largas en los bloques de código en vez de desplazarlas.",
	mermaidTransparent: "Fondo translúcido para Mermaid",
	mermaidTransparentDesc:
		"Usa los colores especificados por el diagrama Mermaid con menor opacidad. Desactívalo para mantener los colores originales de Mermaid.",
	moeTitle: "Contador de visitas",
	moeTheme: "Tema del contador",
	moeThemeDesc:
		"Carpeta de temas en /mct/. Los temas disponibles dependen de los recursos desplegados.",
	moeHeight: "Altura del contador",
	languageTitle: "Idioma",
	languageDesc: "Idioma de la interfaz. Se aplica de inmediato.",
	languageHint: "El contenido de los artículos no se traduce automáticamente.",
	commentLanguageLabel: "Área de comentarios",
	commentLanguageDesc:
		"Idioma del widget de comentarios. «Seguir la interfaz» lo sincroniza con el idioma de arriba.",
	commentLanguageAuto: "Seguir la interfaz",
	advancedTitle: "Avanzado",
	advancedDesc: "Haz una copia de tus ajustes o empieza de nuevo.",
	showExtraPages: "Mostrar páginas extra",
	showExtraPagesDesc:
		"Muestra los botones de Caché y Depuración en la barra lateral. Las páginas ocultas siguen funcionando si se abren por hash de URL.",
	storageNote:
		"Los ajustes solo se guardan en este navegador. Borrar los datos del sitio los restablece.",
	exportPrefs: "Copiar ajustes",
	importPrefs: "Importar del portapapeles",
	importFailed: "No se pudieron leer los ajustes del portapapeles.",
	copied: "Copiado al portapapeles",
	copyFailed: "Error al copiar. Selecciona el texto manualmente.",
	resetAll: "Restablecer todos los ajustes",
	resetConfirm:
		"¿Restablecer todas las opciones de esta página a sus valores por defecto?",
	debugTitle: "Depuración",
	debugDesc: "Opciones y diagnóstico de este navegador y del Service Worker.",
	debugTabOptions: "Opciones",
	debugTabDiagnostics: "Diagnóstico",
	debugEnvironment: "Entorno",
	debugServiceWorker: "Service Worker",
	debugUserAgent: "Agente de usuario",
	debugViewport: "Viewport",
	debugDpr: "Relación de píxeles",
	debugLanguage: "Idioma de la interfaz",
	debugTheme: "Modo de color",
	debugScope: "Ámbito",
	debugController: "Controla esta página",
	debugRegistration: "Registro",
	debugRefresh: "Actualizar",
	debugCopy: "Copiar diagnóstico",
	debugRaw: "Datos sin procesar",
	debugMagicTitle: "Diagnóstico del SW",
	debugMagicDesc:
		"Diagnóstico de solo lectura servido por el propio Service Worker. Se abre sin el enrutador de la página.",
	debugMagicStatus: "Abrir /_sw/status",
	debugMagicHelp: "Abrir lista de comandos",
	debugYes: "Sí",
	debugNo: "No",
	debugNotSupported: "Service Worker no compatible",
	debugBackendTitle: "Direcciones de la API del backend",
	debugBackendDesc:
		"Sustituye las direcciones del backend configuradas en la compilación. Solo se guarda en este navegador; déjalo vacío para usar los valores predeterminados. Se aplica de inmediato a las siguientes peticiones.",
	debugBackendAuth: "Backend de inicio de sesión / claves",
	debugBackendAuthDesc:
		"Sustituye la URL base de la API de inicio de sesión, cuenta y claves de artículos (se añaden rutas como /api/...).",
	debugBackendTwikoo: "Backend de comentarios Twikoo",
	debugBackendTwikooDesc:
		"Sustituye la dirección usada por los comentarios y la administración de Twikoo.",
	debugBackendCounter: "Backend del contador MoeCounter",
	debugBackendCounterDesc:
		"Sustituye la dirección de la API del contador de visitas (se aplica tras recargar).",
	debugBackendPlaceholder: "Déjalo vacío para usar la dirección predeterminada",
	debugBackendReset: "Restablecer",
	debugBackendInvalid:
		"Introduce una dirección que empiece por http:// o https://; déjalo vacío para usar el valor predeterminado.",
	unitMinute: "min",
	unitHour: "h",
	unitDay: "d",
};
