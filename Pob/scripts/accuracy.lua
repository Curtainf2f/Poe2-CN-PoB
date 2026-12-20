-- Run with the community PoB2 src directory as the working directory.
dofile("HeadlessWrapper.lua")
for i=1,#arg,3 do
  local id, file, key = arg[i], assert(io.open(arg[i+1], "rb")), arg[i+2]
  local xml = file:read("*a")
  file:close()
  newBuild()
  loadBuildFromXML(xml, id)
  runCallback("OnFrame")
  local value = build.calcsTab.mainOutput
  for part in key:gmatch("[^.]+") do
    value = type(value) == "table" and value[part] or nil
  end
  print("POB2", id, type(value) == "number" and value or "n/a")
end
