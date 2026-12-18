---
date: 2026-12-18
time: "16:40"
title: "Se añadió la página de registro de cambios"
description: "Presentamos la página Changelog para registrar las actualizaciones y cambios del sitio."
type: feature
tags: ["site", "changelog"]
lang: es
---

## Añadido

- Se añadió la página de lista `/changelog/`, que muestra las actualizaciones en orden cronológico inverso
- Cada entrada del registro de cambios tiene su propia página de detalle, con soporte para contenido extenso y tabla de contenidos (TOC)
- Se añadió una tarjeta de acceso al registro de cambios en la página «Otros»

## Notas

- Se escriben en Markdown y admiten archivos individuales o paquetes de directorio (bundle), donde pueden colocarse recursos como imágenes
- Compatibilidad multilingüe: los archivos `<lang>.md` en el mismo directorio se agrupan automáticamente como una sola entrada
