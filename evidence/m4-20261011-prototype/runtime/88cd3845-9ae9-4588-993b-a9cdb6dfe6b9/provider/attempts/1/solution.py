def solve(value):
    if not value:
        return []
    sorted_intervals = sorted(value, key=lambda x: (x[0], x[1]))
    result = []
    for interval in sorted_intervals:
        start, end = interval[0], interval[1]
        if result and start <= result[-1][1]:
            result[-1][1] = max(result[-1][1], end)
        else:
            result.append([start, end])
    return result
