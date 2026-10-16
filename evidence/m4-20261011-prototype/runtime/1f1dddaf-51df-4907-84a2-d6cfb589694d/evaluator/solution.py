def solve(value):
    """Repair me: remove duplicate integers while preserving their first-occurrence order."""
    seen = set()
    result = []
    for x in value:
        if x not in seen:
            seen.add(x)
            result.append(x)
    return result
