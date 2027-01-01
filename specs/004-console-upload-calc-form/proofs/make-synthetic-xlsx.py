# SYNTHETIC DEFRA-shaped workbook for plumbing proofs only. The numbers are placeholders, not factors.
import openpyxl, sys
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Passenger air"
ws.append(["Activity", "Type", "Class", "Unit", "With RF", "", "", "", "Without RF"])
ws.append(["Flights", "Domestic", "Average passenger", "passenger.km", 0.1, "", "", "", 0.05])
ws.append(["Flights", "Short-haul", "Economy", "passenger.km", 0.2, "", "", "", 0.1])
wb.save(sys.argv[1])
