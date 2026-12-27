# PostgreSQL with the vector type, on the exact version that already holds the data.
FROM postgres:18.7-trixie
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-18-pgvector=1.0.0-* && rm -rf /var/lib/apt/lists/* \
  # The owner of a database may add the extension, so a migration can do it without a superuser. Hosted PostgreSQL works the same way.
  && sed -i '/^trusted/d' /usr/share/postgresql/18/extension/vector.control && echo 'trusted = true' >> /usr/share/postgresql/18/extension/vector.control
