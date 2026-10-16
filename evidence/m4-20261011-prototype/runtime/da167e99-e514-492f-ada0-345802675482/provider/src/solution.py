def solve(value):
    """Merge overlapping/touching intervals; leave a positive gap unmerged."""
    result = []
    for start, end in sorted(value):
        if result and start <= result[-1][1]:
            result[-1][1] = max(result[-1][1], end)
        else:
            result.append([start, end])
    return result
