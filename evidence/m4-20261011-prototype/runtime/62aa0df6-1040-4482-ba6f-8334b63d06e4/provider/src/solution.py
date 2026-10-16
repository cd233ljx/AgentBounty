def solve(value):
    """Repair me: remove duplicate integers while preserving their first-occurrence order."""
    seen = set()
    result = []
    for item in value:
        if item not in seen:
            seen.add(item)
            result.append(item)
    return result
