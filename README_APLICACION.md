# ResQ — Revisión local con la API desplegada

En PowerShell, desde la raíz de `resq-frontend` y en la rama `feature/esp32-frontend-integration`, ejecuta:

```powershell
npm.cmd start -- --configuration development --host localhost --port 4200
```

Abre [http://localhost:4200/login](http://localhost:4200/login) e inicia sesión con tu cuenta ResQ. La configuración de desarrollo usa [la API de Render](https://resq-api-79xy.onrender.com) directamente por HTTPS. Las operaciones que confirmes en el producto se envían a la API real.

## Revisar el alta de un ESP32

1. En **Edificios**, abre un edificio y edita el plano de un piso con una zona activa que te corresponda.
2. Pulsa **Agregar ESP32**. Confirma nombre, código y zona. El formulario muestra las seis capacidades del equipo.
3. Copia el ID desde **Channels › My Channels › Channel Settings** en ThingSpeak y verifica que sea el canal correcto. Esta modalidad requiere el ID al registrar porque el contrato actual no permite añadir o cambiar después la referencia. [Consulta la documentación de ThingSpeak](https://es.mathworks.com/help/thingspeak/channel-settings.html).
4. Registra, activa y coloca el equipo en el plano. Guarda el plano antes de recargar. El editor distingue el borrador local de una sincronización confirmada.
5. Usa **Usar existente** para buscar un equipo por su referencia. Para colocar un dispositivo del catálogo sin referencia, usa **Agregar dispositivo › Usar existente** y el tipo correspondiente.

Una referencia registrada y un dispositivo activo pueden seguir sin mediciones. El servidor importa únicamente las vinculaciones que ya tiene configuradas. No introduzcas claves de ThingSpeak en el formulario.

Para ejecutar pruebas de escritura aisladas, usa la configuración explícita `qa` y el procedimiento de [pruebas E2E](README.md#running-end-to-end-tests). La demo local anterior no es necesaria para ejecutar el producto.
