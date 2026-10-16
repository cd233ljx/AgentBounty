def solve(value):
    """Repair me: sort and merge overlapping or touching closed integer intervals."""
    result = []
    for start, end in value:
        if result and start < result[-1][1]:
            result[-1][1] = end
        else:
            result.append([start, end])
    return result
