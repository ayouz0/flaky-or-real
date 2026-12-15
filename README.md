tells you if a failing test is probably a real bug or just flaky, trained on a dataset i made by running a flaky suite a lot of times with and without bugs i added on purpose

![scores](docs/ranking.png)

```sh
pip install -r requirements.txt
python model/classify.py run1.json run2.json run3.json
```
