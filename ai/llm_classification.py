import os
import time
from dotenv import load_dotenv
from google import genai
from google.genai import types
from google.genai import errors

load_dotenv()

client = genai.Client(
    api_key=os.getenv("GEMINI_API_KEY"),
    http_options=types.HttpOptions(timeout=60000)
)

MODEL = "gemini-3.8-flash"

CATEGORIES = [
    "food",
    "water",
    "medical",
    "shelter",
    "other"
]


def classify_request(text):

    prompt = f"""
    You are a classification system for a humanitarian aid platform.

    Classify the following Egyptian Arabic request into
    exactly ONE category:

    - food: Food, meals, or groceries.
    - water: Drinking water.
    - medical: Medicine, treatment, or medical assistance.
    - shelter: Housing, tents, or damaged homes.
    - other: Requests that do not fit the previous categories.

    Understand Egyptian Arabic dialect.
    Focus on the main requested need.
    Return only the category name.

    Request: {text}
    """

    for attempt in range(3):

        try:
            response = client.models.generate_content(
                model=MODEL,
                contents=prompt
            )

            prediction = response.text.strip().lower()

            if prediction in CATEGORIES:
                return prediction

            return "invalid_response"

        except errors.ClientError as e:

            if e.code == 429:
                print("Rate limit reached. Waiting 65 seconds...")
                time.sleep(65)

            else:
                print("Client Error:", e)
                return "api_error"

        except errors.ServerError as e:

            if attempt == 2:
                print("Server Error:", e)
                return "api_error"

            wait_time = 5 * (2 ** attempt)
            print(f"Server busy. Retrying in {wait_time} seconds...")
            time.sleep(wait_time)

    return "api_error"