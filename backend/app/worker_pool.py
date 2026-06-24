"""Process pool that runs the stera-sdk pipeline outside the API event loop.

A fresh DB engine is created inside each worker task (see pipeline.run_pipeline)
rather than sharing the parent's SQLAlchemy engine/connection pool across the
fork/spawn boundary, since pooled DB connections are not safe to inherit into a
child process.
"""

from concurrent.futures import ProcessPoolExecutor

from app.config import settings

executor = ProcessPoolExecutor(max_workers=settings.max_workers)


def shutdown_executor():
    executor.shutdown(wait=False, cancel_futures=False)
