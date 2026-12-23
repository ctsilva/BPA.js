.PHONY: demo pointcloud test bench
demo:
	node scripts/build.mjs

pointcloud: demo
	open dist/bpa.html

test:
	npm test

bench:
	npm run bench
