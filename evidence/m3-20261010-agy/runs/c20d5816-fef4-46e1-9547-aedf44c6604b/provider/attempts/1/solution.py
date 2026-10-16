def solve(value):
    """Repair me: remove duplicate integers while preserving their first-occurrence order."""
    return list(dict.fromkeys(value))
