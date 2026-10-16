def solve(value):
    if not value:
        return []
    sorted_intervals = sorted(value, key=lambda x: (x[0], x[1]))
    merged = []
    for current in sorted_intervals:
        start, end = current[0], current[1]
        if not merged or start > merged[-1][1]:
            merged.append([start, end])
        else:
            merged[-1][1] = max(merged[-1][1], end)
    return merged
