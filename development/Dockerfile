FROM ubuntu:26.04

ENV USER=tester
ENV HOME=/home/${USER}
ENV PATH="${HOME}/.local/bin:${PATH}"
ENV LANG=C.UTF-8

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl git ca-certificates vim sudo \
    && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --user-group --shell /bin/bash ${USER} \
    && printf '%s\n' "${USER} ALL=(ALL) NOPASSWD:ALL" \
        > /etc/sudoers.d/${USER} \
    && chmod 0440 /etc/sudoers.d/${USER}

USER ${USER}

WORKDIR ${HOME}

RUN mkdir -p ${HOME}/.cache

RUN curl -fsSL https://mise.run | sh

COPY --chown=${USER}:${USER} . ${HOME}/provision

RUN git -C ${HOME}/provision init -q \
    && git -C ${HOME}/provision add -A \
    && git -C ${HOME}/provision -c user.name=tester -c user.email=tester@example.com commit -qm "Local source"

ARG PROFILE=server

RUN MISE_GITHUB_ATTESTATIONS=false \
    MISE_SLSA=false \
    mise -E "${PROFILE}" bootstrap \
      --from ~/provision \
      --from-dir ~/.dotfiles \
      --skip services \
      --force-dotfiles \
      --save-env \
      --yes

CMD ["bash"]
