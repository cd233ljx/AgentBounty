def solve(value):
    """Remove duplicate integers while preserving their first-occurrence order."""
    return list(dict.fromkeys(value))
