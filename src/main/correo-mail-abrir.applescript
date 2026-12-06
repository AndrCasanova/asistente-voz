-- Abre un borrador visible en Mail y devuelve su id.
-- Datos por argv, nunca dentro del texto del guion: para, asunto, cuerpo.
-- Plan B si esta versión de Mail no da `id` de un outgoing message: devolver
-- "dest:" & para y, en correo-mail-enviar.applescript, buscar entre los
-- `outgoing messages` el visible cuyo `address of to recipient 1` sea esa
-- dirección. Hoy, sin id, se devuelve "sinid" y Nube no ofrece enviar por voz.
on run argv
	set para to item 1 of argv
	set asunto to item 2 of argv
	set cuerpo to item 3 of argv
	tell application "Mail"
		set mensaje to make new outgoing message with properties {subject:asunto, content:cuerpo, visible:true}
		if para is not "" then
			tell mensaje to make new to recipient at end of to recipients with properties {address:para}
		end if
		activate
		try
			return (id of mensaje) as text
		on error
			return "sinid"
		end try
	end tell
end run
