p = r'C:\Users\CPXru\Desktop\thumb\01_Active\oc-stats\server.js'
s = open(p, encoding='utf-8').read()

guard = "if (require.main !== module) {\n"
assert guard in s, 'guard not found'
guard_idx = s.index(guard)

# The quota block starts at '// ---- OpenRouter quota'
quota_start = s.index('// ---- OpenRouter quota')
# It ends right before 'module.exports = {'
me_start = s.index('module.exports = {')
quota_block = s[quota_start:me_start]

# Remove it from current location
s = s[:quota_start] + s[me_start:]

# Find the guard again (position may have shifted)
guard_idx = s.index(guard)

# Insert quota block BEFORE the guard
s = s[:guard_idx] + quota_block + '\n' + s[guard_idx:]

open(p, 'w', encoding='utf-8').write(s)
print('moved quota block before guard')

# Verify
gi = s.index(guard)
qi = s.index('// ---- OpenRouter quota')
print('guard at', gi, 'quota at', qi, 'quota before guard:', qi < gi)