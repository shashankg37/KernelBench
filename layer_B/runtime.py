from functools import lru_cache
from .service import Service

@lru_cache
def get_service():
    return Service()
