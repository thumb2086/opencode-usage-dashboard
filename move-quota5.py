p = r'C:\Users\CPXru\Desktop\thumb\01_Active\oc-stats\server.js'
s = open(p, encoding='utf-8').read()

guard_marker = 'if (require.main !== module) {'
assert guard_marker in s
guard_idx = s.index(guard_marker)

quota_marker = '// ---- OpenRouter quota'
assert quota_marker in s
quota_start = s.index(quota_marker)

# quota block is from quota_marker to guard_marker (exclusive)
quota_block = s[quota_start:guard_idx]

# Remove it
s = s[:quota_start] + s[guard_idx:]

# guard is now at the start of what was after quota_block
guard_idx = s.index(guard_marker)

# Insert before guard
s = s[:guard_idx] + quota_block + '\n' + s[guard_idx:]

open(p, 'w', encoding='utf-8').write(s)
print('moved')
print('quota before guard:', s.index(quota_marker) < s.index(guard_marker))