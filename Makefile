.PHONY: dev build preview clean install

dev:
	yarn dev

build:
	yarn build

preview:
	yarn preview

install:
	yarn install

clean:
	rm -rf dist .astro node_modules

reinstall: clean install

# example change
# Go Git CMS — edit posts locally in the CMS editor (no account needed).
cms:
	npx @go-git-cms/gitcms-ide dev --local

# Prepare a raw 3D scan for /collection:  make scan IN=~/Downloads/thing.glb NAME=thing [LENGTH=85]
# Removes debris, centres and faces it to the camera, adds smooth normals, 2K WebP
# textures, meshopt compression. LENGTH (mm) scales it to real size for AR.
scan:
	node scripts/prepare-scan.mjs "$(IN)" public/models/$(NAME).glb $(if $(LENGTH),--length $(LENGTH))
