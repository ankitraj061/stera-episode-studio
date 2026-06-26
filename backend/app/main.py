import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app.db import Base, engine
from app.routers import auth, episodes, jobs, recordings
from app.worker_pool import shutdown_executor

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("stera")


@asynccontextmanager
async def lifespan(app: FastAPI):
    # No migrations tool wired up for this scope (see KNOWN_ISSUES.md) -
    # create_all is idempotent and fine for a take-home, not for prod.
    Base.metadata.create_all(bind=engine)
    yield
    shutdown_executor()


app = FastAPI(title="Stera Episode Studio API", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


app.include_router(auth.router)
app.include_router(recordings.router)
app.include_router(jobs.router)
app.include_router(episodes.router)


@app.get("/health")
def health():
    return {"status": "ok"}
