p = r'C:\Users\CPXru\Desktop\thumb\01_Active\oc-stats\server.js'
s = open(p, encoding='utf-8').read()

guard_marker = 'if (require.main !== module) {'
assert guard_marker in s
guard_idx = s.index(guard_marker)

quota_marker = '// ---- OpenRouter quota'
assert quota_marker in s
quota_start = s.index(quota_marker)

# The quota block ends at 'module.exports = {'
me_marker = 'module.exports = {'
assert me_marker in s
me_start = s.index(me_marker)

# Extract quota block
quota_block = s[quota_start:me_start]

# Remove from current location
s = s[:quota_start] + s[me_start:]

# Recompute guard position
guard_idx = s.index(guard_marker)

# Insert before guard
s = s[:guard_idx] + quota_block + '\n' + s[guard_idx:]

open(p, 'w', encoding='utf-8').write(s)
print('moved')
print('quota before guard:', s.index(quota_marker) < s.index(guard_marker))