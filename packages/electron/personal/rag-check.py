"""Run inside the trusted Executor RAG environment with its own PYTHONPATH and test home."""
import json
import math
import statistics
import sys
import time

from executor_rag.config import load_config
from executor_rag.retrieval.context import format_context
from executor_rag.retrieval.search import search

CASES = [
    ("Luau type refinements", "refinements.md"),
    ("Luau unions and intersections", "unions-and-intersections.md"),
    ("Luau как работают generics", "generics.md"),
    ("Luau strict mode", "overview.md"),
    ("Luau type functions", "type-functions.md"),
    ("Luau что такое sealed tables", "tables.md"),
    ("Luau sandbox", "sandbox.md"),
    ("Luau syntax continue", "syntax.md"),
    ("Luau performance native code", "performance.md"),
    ("Luau grammar", "grammar.md"),
    ("Luau как работает table.freeze", "function-table-freeze.md"),
    ("Luau table.clone", "function-table-clone.md"),
    ("Luau table.clear", "function-table-clear.md"),
    ("Luau math.lerp", "function-math-lerp.md"),
    ("Luau coroutine.close", "function-coroutine-close.md"),
    ("Luau как работает math.map", "function-math-map.md"),
    ("Luau generalized iteration", "generalized-iteration.md"),
    ("Luau bit32.byteswap", "function-bit32-byteswap.md"),
    ("Luau string.pack string.unpack", "function-string-pack-unpack.md"),
    ("Luau const keyword", "const-keyword.md"),
    ("Как приготовить чай?", None),
    ("Сколько лун у Марса?", None),
    ("Luau version 99.87 release notes", None),
    ("UnknownTelemetryV7129", None),
]


def workload(core):
    if not core:
        return CASES
    from executor_rag.benchmark import _load_dataset
    return [(row["query"], None if row.get("negative") else set(map(str.lower, row["expected"])))
            for row in _load_dataset(None)["queries"]]


def measure(profile, core=False):
    from executor_rag.benchmark import _metrics_for_query
    cases = workload(core)
    cfg = load_config()
    latencies, ranks, sizes, false = [], [], [], []
    start, cpu = time.perf_counter(), time.process_time()
    for question, expected in cases:
        tick = time.perf_counter()
        result = search(cfg, question, profile_name=profile, no_cache=True)
        ctx = format_context(cfg, result, profile_name=profile)
        latencies.append(1000 * (time.perf_counter() - tick))
        sizes.append(ctx["tokens"])
        if expected is None:
            false.append(bool(ctx["injected"]))
        elif core:
            metrics = _metrics_for_query(result["results"], expected)
            ranks.append(1/metrics["mrr@10"] if metrics["recall@5"] else 0)
        else:
            ranks.append(next((i for i, row in enumerate(result["results"][:5], 1)
                               if row.get("title") == expected), 0))
    elapsed = time.perf_counter() - start
    return dict(profile=profile, version=result["version"], count=len(cases), positive=len(ranks), negative=len(false),
                recall5=statistics.mean(bool(rank) for rank in ranks),
                mrr5=statistics.mean(1/rank if rank else 0 for rank in ranks),
                false_inject=statistics.mean(false), p50_ms=statistics.median(latencies),
                p95_ms=sorted(latencies)[math.ceil(.95 * len(latencies))-1],
                mean_tokens=statistics.mean(sizes), cpu_seconds=time.process_time()-cpu,
                wall_seconds=elapsed)


if __name__ == "__main__":
    print(json.dumps(measure("fast", "--core" in sys.argv)))
