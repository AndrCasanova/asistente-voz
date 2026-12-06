-- Lee el asunto actual de un borrador de Mail o lo envía.
-- argv: modo ("asunto" o "enviar") y el id que devolvió correo-mail-abrir.
-- Devuelve el asunto tal como está ahora: el usuario pudo editarlo.
on run argv
	set modo to item 1 of argv
	set referencia to item 2 of argv
	if modo is not "asunto" and modo is not "enviar" then error "modo desconocido" number 2
	tell application "Mail"
		set coincidencias to (outgoing messages whose id is (referencia as integer))
		if (count of coincidencias) is 0 then error "ya no encuentro ese borrador en Mail; ¿lo cerraste?" number 3
		set mensaje to item 1 of coincidencias
		set asunto to subject of mensaje
		if modo is "enviar" then send mensaje
		return asunto
	end tell
end run
