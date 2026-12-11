import importlib
import sys


def best_match(process, fuzz, query, choices):
    return process.extractOne(query, choices, scorer=fuzz.ratio, score_cutoff=80)


def main(package):
    process = importlib.import_module(f"{package}.process")
    fuzz = importlib.import_module(f"{package}.fuzz")
    cases = [
        ("exact with normalization", " BLUE Whale! ", ["Green Crab", "Blue Whale"], ("Blue Whale", 100)),
        ("typo", "kitte", ["puppy", "kitten"], ("kitten", 91)),
        ("tie", "blue", ["Blue", "BLUE"], ("Blue", 100)),
        ("below cutoff", "blue", ["red"], None),
        ("empty choices", "blue", [], None),
    ]
    for label, query, choices, expected in cases:
        actual = best_match(process, fuzz, query, choices)
        if actual != expected:
            raise AssertionError(f"{package}: {label}: expected {expected!r}, got {actual!r}")
        print(f"{package}: {label}: {actual!r}")


if __name__ == "__main__":
    main(sys.argv[1])
