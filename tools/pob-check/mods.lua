-- Puts each mod (MODS_FILE: "template<TAB>mod text" lines) alone on a ring in Ring 1 and asks PoB what it changes:
-- main skill DPS, effective HP and life, against the same ring with no mods. Writes OUT_FILE as TSV.
local f = assert(io.open(BUILD_FILE, "r"))
local xml = f:read("*a")
f:close()
MAIN_OBJECT.main:SetMode("BUILD", false, "check", xml)
for _ = 1, 3 do MAIN_OBJECT:OnFrame() end
local build = MAIN_OBJECT.main.modes["BUILD"]
local calc = build.calcsTab:GetMiscCalculator()
local slot = SLOT or "Ring 1"

local function ring(lines)
  return new("Item"):Item("Rarity: RARE\nCheck\n" .. (BASE or "Iron Ring") .. "\nImplicits: 0\n" .. lines)
end
local function measure(item)
  local o = calc({ repSlotName = slot, repItem = item })
  local m = o.Minion or {}  -- a minion skill has its damage there
  local dps = (o.CombinedDPS or 0) > 0 and o.CombinedDPS or o.TotalDPS or 0
  return dps > 0 and dps or m.CombinedDPS or m.TotalDPS or 0, o.TotalEHP or 0, o.Life or 0
end

local out = assert(io.open(OUT_FILE, "w"))
local d0, e0, l0 = measure(ring(""))
out:write(string.format("#base\t%.4f\t%.4f\t%.4f\t%s\n", d0, e0, l0, build.calcsTab.mainOutput and "ok" or "no-output"))
for line in io.lines(MODS_FILE) do
  local template, text = line:match("^(.-)\t(.*)$")
  if template then
    local ok, d, e, l = pcall(function()
      local item = ring(text)
      local m = item.explicitModLines[1]
      if not m or not m.modList or #m.modList == 0 then return "unparsed" end
      return measure(item)
    end)
    if not ok then out:write(template, "\terror\t", tostring(d):gsub("[\t\n]", " "), "\n")
    elseif d == "unparsed" then out:write(template, "\tunparsed\n")
    else out:write(string.format("%s\t%.6f\t%.6f\t%.6f\n", template, d0 > 0 and d / d0 - 1 or 0, e0 > 0 and e / e0 - 1 or 0, l0 > 0 and l / l0 - 1 or 0)) end
  end
end
out:close()
