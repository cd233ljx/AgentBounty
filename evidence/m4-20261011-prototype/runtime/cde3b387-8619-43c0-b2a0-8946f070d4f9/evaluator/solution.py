def solve(value):
    """Return unique integers in their original first-occurrence order."""
    seen = set()
    result = []
    for item in value:
        if item not in seen:
            seen.add(item)
            result.append(item)
    return result
