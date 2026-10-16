def solve(value):
    """Repair me: sort and merge overlapping or touching closed integer intervals."""
    if not value:
        return []
    intervals = sorted([list(item) for item in value], key=lambda x: (x[0], x[1]))
    result = [intervals[0]]
    for start, end in intervals[1:]:
        if start <= result[-1][1]:
            result[-1][1] = max(result[-1][1], end)
        else:
            result.append([start, end])
    return result
