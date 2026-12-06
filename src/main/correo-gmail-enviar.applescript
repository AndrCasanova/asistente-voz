-- Pulsa Cmd+Enter (enviar en Gmail) solo si hay un navegador abierto con una
-- ventana titulada Gmail y esa ventana queda al frente. No lleva datos.
-- Sale con error 4 si no la encuentra; con permiso de Accesibilidad denegado
-- System Events falla con 1002 o -25211.
on run argv
	set navegadores to {"Google Chrome", "Brave Browser", "Microsoft Edge", "Arc", "Safari"}
	tell application "System Events"
		repeat with nombre in navegadores
			if exists process (contents of nombre) then
				tell process (contents of nombre)
					repeat with ventana in windows
						set titulo to ""
						try
							set titulo to name of ventana
						end try
						if titulo contains "Gmail" then
							set frontmost to true
							perform action "AXRaise" of ventana
							delay 0.4
							set alFrente to false
							try
								set alFrente to (frontmost and ((name of window 1) contains "Gmail"))
							end try
							if not alFrente then error "no encontré una ventana de Gmail al frente" number 4
							keystroke return using command down
							return "ok"
						end if
					end repeat
				end tell
			end if
		end repeat
	end tell
	error "no encontré una ventana de Gmail" number 4
end run
